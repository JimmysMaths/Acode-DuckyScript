import plugin from "../plugin.json";
import { createCompletionSource } from "./editor/completion.js";
import { createCompletionInfo } from "./editor/completionInfo.js";
import { createDuckyLanguage } from "./editor/highlight.js";
import { createLinter, lintState } from "./editor/lint.js";
import { installRunButton } from "./editor/runButton.js";
import { installAutoMode } from "./editor/autoMode.js";
import { openDryRunPage } from "./dryrun/page.js";
import { DUCKY_ENGINE, FLIPPER_ENGINE } from "./dryrun/engines.js";
import { createFlipperCompletion, createFlipperLanguage, createFlipperLinter, flipperLintState } from "./flipper/editor.js";

const MODE = "DuckyScript";
const EXTENSIONS = ["ducky", "dd"];
// Hak5 payloads are named payload.txt; claim those without taking over every .txt.
const FILENAMES = [/^payload\.txt$/i];
const COMMAND_PROBLEMS = "duckyscript.showProblems";
const COMMAND_DRY_RUN = "duckyscript.dryRun";
// Flipper Zero BadUSB (Momentum). Its scripts are plain .txt files, so no
// extension is claimed: .txt files in a "badusb" folder switch automatically,
// anything else through the language menu.
const FLIPPER_MODE = "BadUSB";

/** A file is DuckyScript if it uses the mode (by extension, payload.txt or the language menu). */
const isDucky = (file) => file?.currentMode === MODE.toLowerCase();
const isFlipper = (file) => file?.currentMode === FLIPPER_MODE.toLowerCase();
const isPayload = (file) => isDucky(file) || isFlipper(file);
const lintStateFor = (file, state) => (isFlipper(file) ? flipperLintState(state) : lintState(state));

class DuckyScriptPlugin {
	baseUrl = "";
	registered = false;
	uninstallRunButton = null;
	uninstallAutoMode = null;

	async init() {
		const language = acode.require("@codemirror/language");
		const autocomplete = acode.require("@codemirror/autocomplete");
		const lint = acode.require("@codemirror/lint");
		const editorLanguages = acode.require("editorLanguages");
		if (!language || !autocomplete || !lint || !editorLanguages) {
			acode.require("toast")?.("DuckyScript plugin needs Acode 1.13.8 or newer.");
			return;
		}

		const duckyLanguage = createDuckyLanguage(language, {
			autocomplete: createCompletionSource(autocomplete),
		});
		const completionInfo = createCompletionInfo(autocomplete);
		const extensions = [duckyLanguage, createLinter(lint), completionInfo];

		editorLanguages.register(MODE, EXTENSIONS, "DuckyScript", () => extensions, {
			aliases: ["ducky", "duckyscript"],
			filenameMatchers: FILENAMES,
		});
		const flipperExtensions = [
			createFlipperLanguage(language, { autocomplete: createFlipperCompletion(autocomplete) }),
			createFlipperLinter(lint),
			completionInfo,
		];
		editorLanguages.register(FLIPPER_MODE, [], "Flipper BadUSB", () => flipperExtensions, {
			aliases: ["flipper", "badusb", "flipper badusb"],
		});
		this.registered = true;

		const { editorManager } = window;

		// On phones Acode hides in-text error marks, so offer a list of problems.
		acode.addCommand({
			name: COMMAND_PROBLEMS,
			description: "DuckyScript: Show problems",
			exec: (view) => {
				const count = lintStateFor(editorManager.activeFile, view.state).length;
				const toast = acode.require("toast");
				if (!count) {
					toast?.("DuckyScript: no problems found.");
					return true;
				}
				lint.forceLinting(view);
				lint.openLintPanel(view);
				return true;
			},
		});

		// ▶ in the header runs a dry run, like the HTML preview for web files.
		const openDryRun = (file) => openDryRunPage(file, { editorManager, engine: isFlipper(file) ? FLIPPER_ENGINE : DUCKY_ENGINE });
		this.uninstallRunButton = installRunButton({ editorManager, isDucky: isPayload, onRun: openDryRun });
		this.uninstallAutoMode = installAutoMode({ editorManager, modes: { badusb: FLIPPER_MODE.toLowerCase(), ducky: MODE.toLowerCase() } });
		acode.addCommand({
			name: COMMAND_DRY_RUN,
			description: "DuckyScript: Dry run",
			exec: () => {
				const file = editorManager.activeFile;
				if (!isPayload(file)) {
					acode.require("toast")?.("Open a DuckyScript or Flipper BadUSB file first.");
					return false;
				}
				openDryRun(file);
				return true;
			},
		});
	}

	async destroy() {
		if (!this.registered) return;
		acode.require("editorLanguages")?.unregister(MODE);
		acode.require("editorLanguages")?.unregister(FLIPPER_MODE);
		document.getElementById("ducky-completion-info-css")?.remove();
		this.uninstallAutoMode?.();
		this.uninstallAutoMode = null;
		acode.removeCommand(COMMAND_PROBLEMS);
		acode.removeCommand(COMMAND_DRY_RUN);
		this.uninstallRunButton?.();
		this.uninstallRunButton = null;
		this.registered = false;
	}
}

if (window.acode) {
	const instance = new DuckyScriptPlugin();
	acode.setPluginInit(plugin.id, async (baseUrl, $page, { cacheFileUrl, cacheFile }) => {
		instance.baseUrl = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
		await instance.init($page, cacheFile, cacheFileUrl);
	});
	acode.setPluginUnmount(plugin.id, () => {
		instance.destroy();
	});
}
