/**
 * Opens the dry run as a full-screen Acode page (back button closes it).
 */
import { createDryRunView } from "./view.js";

const SETTINGS_KEY = "duckyscript.dryrun.settings";
const ACTION_ID = "duckyscript-dryrun";

function loadSettings() {
	try {
		return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
	} catch {
		return {};
	}
}

function saveSettings(settings) {
	try {
		const { speed, ...rest } = settings;
		// JSON has no Infinity: store "Instant" as -1.
		localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...rest, speed: speed === Infinity ? -1 : speed }));
	} catch {
		/* storage full or unavailable: settings just won't persist */
	}
}

/** Text of an open file: the live editor for the active file, else its saved session. */
function fileText(file, editorManager) {
	if (file === editorManager.activeFile && editorManager.editor) return editorManager.editor.state.doc.toString();
	const doc = file.session?.doc;
	return doc ? doc.toString() : "";
}

/** Put the cursor on `line` of `file` and bring it into view. */
function jumpTo(file, line, editorManager) {
	if (file !== editorManager.activeFile) file.makeActive?.();
	const view = editorManager.editor;
	if (!view) return;
	const doc = view.state.doc;
	const target = doc.line(Math.max(1, Math.min(line, doc.lines)));
	view.dispatch({ selection: { anchor: target.from, head: target.to }, scrollIntoView: true });
	view.focus();
}

/** Ask for a Flipper .kl file and read its 256 bytes. */
async function pickKlFile() {
	const fileBrowser = acode.require("fileBrowser");
	const fsOperation = acode.require("fsOperation");
	const picked = await fileBrowser("file", "Select a Flipper keyboard layout (.kl)");
	if (!picked?.url) return null;
	const buffer = await fsOperation(picked.url).readFile();
	const bytes = new Uint8Array(buffer);
	if (bytes.length < 256) throw new Error(`${picked.name || "That file"} is ${bytes.length} bytes; a .kl layout is 256 bytes.`);
	const name = (picked.name || "custom.kl").replace(/\.kl$/i, "");
	return { name, data: Array.from(bytes.slice(0, 256)) };
}

export function openDryRunPage(file, { editorManager, engine }) {
	const Page = acode.require("page");
	const actionStack = acode.require("actionStack");
	const source = fileText(file, editorManager);

	const stored = loadSettings();
	if (stored.speed === -1) stored.speed = Infinity;

	const $page = Page(`Dry run: ${file.filename}`);
	let view;
	view = createDryRunView({
		source,
		filename: file.filename,
		settings: stored,
		engine,
		onSettingsChange: saveSettings,
		pickKl: pickKlFile,
		onJump: (line) => {
			$page.hide();
			// Let the page close before moving the editor's cursor.
			setTimeout(() => jumpTo(file, line, editorManager), 50);
		},
	});

	const $body = document.createElement("main");
	$body.className = "main ducky-dryrun-host";
	Object.assign($body.style, { position: "absolute", left: "0", right: "0", bottom: "0", top: "45px", overflow: "hidden" });
	$body.append(view.root);
	$page.body = $body;

	actionStack.push({ id: ACTION_ID, action: $page.hide });
	$page.onhide = () => {
		actionStack.remove(ACTION_ID);
		view.destroy();
	};

	app.append($page);
	// Size the body to sit exactly under the page header.
	requestAnimationFrame(() => {
		const header = $page.header;
		if (header?.offsetHeight) $body.style.top = `${header.offsetHeight}px`;
	});
	view.start();
	return $page;
}
