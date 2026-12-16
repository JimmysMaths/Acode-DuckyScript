/**
 * Opens .txt files by the folder they are in:
 *   badusb/            → Flipper BadUSB
 *   ducky/ or payload/ → DuckyScript (USB Rubber Ducky)
 * Only the folder the file is directly in counts, and names ignore case.
 *
 * Acode picks a mode from the file name only, and payloads are plain .txt
 * files, so the folder is the only hint. Acode re-detects modes by name
 * (e.g. for every open file after plugins load), which would undo the switch,
 * so the rule is applied again whenever a matching file falls back to "text".
 *
 * Choosing a language from Acode's menu stores it for the whole extension
 * (localStorage.modeassoc[".txt"]); when that is set the user has decided
 * and this rule stays out of the way.
 */
const BADUSB_FOLDER = /(^|[\/:])badusb\/[^/]*\.txt$/i;
const DUCKY_FOLDER = /(^|[\/:])(ducky|payload)\/[^/]*\.txt$/i;

function pathOf(file) {
	let uri = String(file?.uri || "");
	try {
		uri = decodeURIComponent(uri);
	} catch (_) {
		/* keep it encoded */
	}
	return uri;
}

export function isBadUsbPath(file) {
	return BADUSB_FOLDER.test(pathOf(file));
}

export function isDuckyFolderPath(file) {
	return DUCKY_FOLDER.test(pathOf(file));
}

/** "badusb", "ducky" or null for a file's folder. */
export function folderKind(file) {
	if (isBadUsbPath(file)) return "badusb";
	if (isDuckyFolderPath(file)) return "ducky";
	return null;
}

function userChoseTxtMode() {
	try {
		const assoc = JSON.parse(localStorage.getItem("modeassoc") || "{}");
		return !!assoc?.[".txt"];
	} catch (_) {
		return false;
	}
}

/** `modes` maps a folder kind to an Acode mode name: { badusb: "badusb", ducky: "duckyscript" }. */
export function installAutoMode({ editorManager, modes }) {
	const attached = new Set();

	function apply(file) {
		if (!file || file.type !== "editor") return;
		const mode = modes[folderKind(file)];
		if (!mode) return;
		if (file.currentMode === mode || file.currentMode !== "text" || userChoseTxtMode()) return;
		file.setMode(mode, { recommend: false });
		if (file === editorManager.activeFile && file.loaded && !file.loading) editorManager.reapplyActiveFile?.();
		if (file === editorManager.activeFile) editorManager.emit("file-loaded", file); // refresh the ▶ button
	}

	// "changemode" fires before the change, so look again on the next tick.
	const onChangeMode = (event) => setTimeout(() => apply(event?.target), 0);

	function attach(file) {
		if (!file || attached.has(file) || typeof file.on !== "function") return;
		attached.add(file);
		file.on("changemode", onChangeMode);
		apply(file);
	}
	const onClose = (file) => attached.delete(file);

	(editorManager.files || []).forEach(attach);
	editorManager.on("new-file", attach);
	editorManager.on("remove-file", onClose);

	return function uninstall() {
		editorManager.off("new-file", attach);
		editorManager.off("remove-file", onClose);
		for (const file of attached) file.off("changemode", onChangeMode);
		attached.clear();
	};
}
