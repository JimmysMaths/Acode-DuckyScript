/**
 * Shows Acode's ▶ (run) button for DuckyScript files and runs `onRun(file)`
 * when it is tapped, instead of Acode's HTML preview.
 *
 * Acode asks each file whether it can run through a "canrun" event, and the
 * ▶ button fires the file's "run" event; both can be taken over with
 * preventDefault() (lib/editorFile.js in Acode 1.13.8).
 */
export function installRunButton({ editorManager, isDucky, onRun }) {
	const attached = new Set();

	const onCanRun = (event) => {
		const file = event.target;
		if (!isDucky(file)) return; // let Acode decide for every other file
		event.preventDefault();
		file.writeCanRun(() => true);
	};

	const onRunEvent = (event) => {
		const file = event.target;
		if (!isDucky(file)) return;
		event.preventDefault(); // skip Acode's browser preview
		onRun(file);
	};

	// Choosing DuckyScript from the language menu should show ▶ right away.
	// "changemode" fires before the new mode is applied, so check on the next tick.
	const onChangeMode = (event) => {
		const file = event?.target;
		if (file && file === editorManager.activeFile) setTimeout(refresh, 0);
	};

	function attach(file) {
		if (!file || attached.has(file) || typeof file.on !== "function") return;
		attached.add(file);
		file.on("canrun", onCanRun);
		file.on("run", onRunEvent);
		file.on("changemode", onChangeMode);
	}

	function onClose(file) {
		attached.delete(file);
	}

	/** Ask Acode to re-check the ▶ button for the active file. */
	function refresh() {
		const file = editorManager.activeFile;
		// "file-loaded" only drives the ▶ visibility check in Acode's core.
		if (file) editorManager.emit("file-loaded", file);
	}

	(editorManager.files || []).forEach(attach);
	editorManager.on("new-file", attach);
	editorManager.on("remove-file", onClose);
	refresh();

	return function uninstall() {
		editorManager.off("new-file", attach);
		editorManager.off("remove-file", onClose);
		for (const file of attached) {
			file.off("canrun", onCanRun);
			file.off("run", onRunEvent);
			file.off("changemode", onChangeMode);
		}
		attached.clear();
		refresh();
	};
}
