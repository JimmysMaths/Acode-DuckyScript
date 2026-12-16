/**
 * Editor support for Flipper BadUSB: highlighting, completion and linting.
 * CodeMirror modules are passed in from acode.require, like the DuckyScript side.
 */
import { parseFlipper } from "./parser.js";
import { COMMANDS, KEYS, MEDIA_KEYS, MODIFIERS, MOUSE_BUTTONS, has } from "./spec.js";

/* ------------------------------------------------------------------ */
/* Highlighting                                                        */
/* ------------------------------------------------------------------ */

const MODIFIER_RE = /^(CTRL|CONTROL|SHIFT|ALT|GUI|WINDOWS)(?=$|[\s-])/;
const NUMBER_ARGS = new Set(["uint", "int", "xy", "digits"]);

function keyToken(stream) {
	if (stream.eat("-")) return "operator";
	if (stream.match(MODIFIER_RE)) return "modifier";
	const word = stream.match(/^\S+/, false)?.[0] || "";
	if (has(KEYS, word) || has(MOUSE_BUTTONS, word)) {
		stream.match(/^\S+/);
		return "atom";
	}
	if (word.length === 1) {
		stream.next();
		return "atom";
	}
	stream.skipToEnd();
	return "invalid";
}

export const flipperStreamSpec = {
	name: "flipper-badusb",
	startState: () => ({ mode: null }),
	copyState: (s) => ({ ...s }),
	token(stream, state) {
		if (stream.sol()) state.mode = "first";
		if (state.mode === "text") {
			// Exactly one space separates the command from the typed text.
			if (state.space) {
				state.space = false;
				if (stream.eat(" ")) return null;
			}
			stream.skipToEnd();
			return "string";
		}
		if (stream.eatSpace()) return null;

		if (state.mode === "first") {
			const word = stream.match(/^\S+/, false)[0];
			if (word === "REM") {
				stream.skipToEnd();
				return "comment";
			}
			if (has(COMMANDS, word)) {
				stream.match(/^\S+/);
				const args = COMMANDS[word].args;
				state.mode = args === "text" || args === "id" || args === "bleid" ? "text" : NUMBER_ARGS.has(args) ? "number" : args === "media" ? "media" : args === "none" ? "rest" : "keys";
				state.space = true;
				return "keyword";
			}
			if (has(MOUSE_BUTTONS, word)) {
				stream.match(/^\S+/);
				state.mode = "rest";
				return "keyword";
			}
			state.mode = "keys";
			return keyToken(stream);
		}
		switch (state.mode) {
			case "number":
				if (stream.match(/^-?\d+/)) return "number";
				stream.skipToEnd();
				return "invalid";
			case "media": {
				const word = stream.match(/^\S+/)[0];
				return has(MEDIA_KEYS, word) ? "atom" : "invalid";
			}
			case "keys":
				return keyToken(stream);
			default:
				stream.skipToEnd();
				return "invalid";
		}
	},
	languageData: { commentTokens: { line: "REM" } },
};

export function createFlipperLanguage(language, extraLanguageData = {}) {
	return language.StreamLanguage.define({
		...flipperStreamSpec,
		languageData: { ...flipperStreamSpec.languageData, ...extraLanguageData },
	});
}

/* ------------------------------------------------------------------ */
/* Completion                                                          */
/* ------------------------------------------------------------------ */

const GROUP_LABEL = { comment: "comment", device: "device", timing: "timing", inject: "typing", keys: "keys", flow: "control", mouse: "mouse" };
const option = (label, type, detail, info, boost = 0) => ({ label, type, detail, info, boost });

const COMMAND_OPTIONS = Object.entries(COMMANDS).map(([name, c]) =>
	option(name, "keyword", GROUP_LABEL[c.group] || "", c.doc, c.alias ? -2 : ["STRING", "STRINGLN", "DELAY", "GUI", "REM", "ENTER"].includes(name) ? 2 : 0),
);
const MODIFIER_OPTIONS = Object.entries(MODIFIERS).map(([name, doc]) => option(name, "keyword", "modifier", doc, name === "CONTROL" || name === "WINDOWS" ? -2 : 1));
const KEY_OPTIONS = Object.entries(KEYS).map(([name, doc]) => option(name, "constant", "key", doc, /^F\d+$/.test(name) ? -1 : 0));
const MEDIA_OPTIONS = Object.entries(MEDIA_KEYS).map(([name, doc]) => option(name, "constant", "media key", doc));
const MOUSE_OPTIONS = Object.entries(MOUSE_BUTTONS).map(([name, doc]) => option(name, "keyword", "mouse", doc, name.includes("_") || name.startsWith("WHEEL") ? -2 : 0));

const SNIPPETS = [
	["ID ${1:046D}:${2:C31C} ${3:Logitech}:${4:Keyboard}", "ID VID:PID …", "Custom USB ID (first line only)"],
	["GUI r\nDELAY ${1:500}\nSTRINGLN ${2:powershell}", "Windows Run dialog", "GUI r, wait, type a command"],
	["REM Title: ${1:title}\nREM Author: ${2:author}\nREM Target: ${3:Windows 10/11}\n\n${4}", "Script header", "Comment header"],
	["HOLD ${1:SHIFT}\n${2}\nRELEASE ${1:SHIFT}", "HOLD … RELEASE", "Hold a key while doing something"],
];

export function createFlipperCompletion(autocomplete) {
	const snippets = SNIPPETS.map(([tpl, label, detail]) => autocomplete.snippetCompletion(tpl, { label, detail, type: "text", boost: -1 }));
	return (ctx) => {
		const line = ctx.state.doc.lineAt(ctx.pos);
		const before = line.text.slice(0, ctx.pos - line.from);
		const word = /[A-Za-z0-9_]*$/.exec(before)[0];
		const head = before.slice(0, before.length - word.length);
		if (!word && !ctx.explicit) return null;
		let options;
		if (/^\s*$/.test(head)) options = [...COMMAND_OPTIONS, ...MODIFIER_OPTIONS, ...KEY_OPTIONS, ...MOUSE_OPTIONS, ...snippets];
		else if (/^\s*MEDIA $/.test(head)) options = MEDIA_OPTIONS;
		else if (/^\s*(HOLD|RELEASE) $/.test(head)) options = [...KEY_OPTIONS, ...MODIFIER_OPTIONS, ...MOUSE_OPTIONS];
		else if (/^\s*(SYSRQ|GLOBE) $/.test(head)) options = KEY_OPTIONS;
		else if (/^\s*((CTRL|CONTROL|SHIFT|ALT|GUI|WINDOWS)[ -])+$/.test(head)) options = [...MODIFIER_OPTIONS, ...KEY_OPTIONS];
		else return null;
		return { from: ctx.pos - word.length, options, validFor: /^[A-Za-z0-9_]*$/ };
	};
}

/* ------------------------------------------------------------------ */
/* Linting                                                             */
/* ------------------------------------------------------------------ */

const cache = new WeakMap();

export function analyzeFlipper(doc) {
	let result = cache.get(doc);
	if (!result) {
		result = parseFlipper(doc.toString());
		cache.set(doc, result);
	}
	return result;
}

export function flipperLintState(state) {
	const length = state.doc.length;
	return analyzeFlipper(state.doc).diagnostics.map((d) => {
		const from = Math.min(d.from, length);
		return { from, to: Math.max(from, Math.min(d.to, length)), severity: d.severity, message: d.message, source: "Flipper BadUSB" };
	});
}

export function createFlipperLinter(lint) {
	return lint.linter((view) => flipperLintState(view.state));
}
