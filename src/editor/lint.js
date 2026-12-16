/**
 * Live DuckyScript linting with Acode's @codemirror/lint.
 *
 * No linter config is passed: @codemirror/lint merges the configs of every
 * linter in the editor and throws on conflicting values, and Acode's own
 * diagnostics linter already sets markerFilter/tooltipFilter/autoPanel.
 */
import { analyze } from "./analysis.js";

/** Diagnostics for a CodeMirror state, clamped to the document. */
export function lintState(state) {
	const length = state.doc.length;
	return analyze(state.doc).diagnostics.map((d) => {
		const from = Math.min(d.from, length);
		return {
			from,
			to: Math.max(from, Math.min(d.to, length)),
			severity: d.severity,
			message: d.message,
			source: "DuckyScript",
		};
	});
}

export function createLinter(lint) {
	return lint.linter((view) => lintState(view.state));
}
