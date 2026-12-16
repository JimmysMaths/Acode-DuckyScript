/**
 * Context-aware autocomplete for DuckyScript.
 *
 * `autocomplete` is Acode's @codemirror/autocomplete module (passed in so the
 * plugin never bundles its own copy).
 */
import {
	ATTACKMODE_FLAGS,
	ATTACKMODE_PREFIXES,
	COMMANDS,
	CONSTANTS,
	INTERNAL_VARS,
	KEYS,
	MODIFIERS,
	has,
} from "../language/spec.js";
import { analyze } from "./analysis.js";

const COMMON = new Set(["STRING", "STRINGLN", "DELAY", "ENTER", "GUI", "REM", "IF", "VAR", "DEFINE", "WHILE", "FUNCTION", "ATTACKMODE", "CTRL", "ALT", "SHIFT", "TAB"]);
const GROUP_LABEL = {
	comment: "comment",
	inject: "typing",
	timing: "timing",
	decl: "declaration",
	flow: "control flow",
	keys: "keys",
	random: "random",
	device: "device",
	payload: "payload",
};

/**
 * Snippet templates. Fields are numbered (${1:default}) and visited in order;
 * repeating a number links the copies. Never write ${10}: CodeMirror reads a
 * bare number as a field index, not as placeholder text. \t = one indent.
 */
const SNIPPETS = [
	["IF (${1:condition}) THEN\n\t${2}\nEND_IF", "IF … END_IF", "IF block"],
	["IF (${1:condition}) THEN\n\t${2}\nELSE\n\t${3}\nEND_IF", "IF … ELSE … END_IF", "IF / ELSE block"],
	["ELSE IF (${1:condition}) THEN\n\t${2}", "ELSE IF …", "Another IF branch"],
	["WHILE (${1:condition})\n\t${2}\nEND_WHILE", "WHILE … END_WHILE", "Loop while a condition is TRUE"],
	["VAR $${1:i} = 0\nWHILE ($${1:i} < ${2:10})\n\t${3}\n\t$${1:i} = ($${1:i} + 1)\nEND_WHILE", "WHILE counter loop", "Repeat a block N times"],
	["FUNCTION ${1:NAME}()\n\t${2}\nEND_FUNCTION", "FUNCTION … END_FUNCTION", "Define a function"],
	["STRING\n${1}\nEND_STRING", "STRING block", "Type several lines (no ENTER)"],
	["STRINGLN\n${1}\nEND_STRINGLN", "STRINGLN block", "Type several lines, ENTER after each"],
	["REM_BLOCK\n${1}\nEND_REM", "REM_BLOCK … END_REM", "Multi-line comment"],
	["BUTTON_DEF\n\t${1}\nEND_BUTTON", "BUTTON_DEF … END_BUTTON", "Code to run on button press"],
	["IF_DEFINED_TRUE ${1:#NAME}\n\t${2}\nEND_IF_DEFINED", "IF_DEFINED_TRUE … END_IF_DEFINED", "Compile-time IF on a DEFINE"],
	["VAR $${1:name} = ${2:0}", "VAR $name = …", "Declare a variable"],
	["DEFINE #${1:NAME} ${2:value}", "DEFINE #NAME …", "Compile-time constant"],
	["IF ($_OS == ${1:WINDOWS}) THEN\n\t${2}\nELSE IF ($_OS == MACOS) THEN\n\t${3}\nELSE IF ($_OS == LINUX) THEN\n\t${4}\nEND_IF", "IF $_OS … (per-OS branches)", "Branch on the detected host OS (needs EXTENSION OS_DETECT)"],
	["GUI r\nDELAY ${1:500}\nSTRINGLN ${2:powershell}", "Windows Run dialog", "GUI r, wait, type a command"],
	["REM Title: ${1:title}\nREM Author: ${2:author}\nREM Description: ${3:description}\nREM Target: ${4:Windows 10/11}\nREM Version: 1.0\nREM Category: ${5:General}\n\n${6}", "Payload header", "Hak5-style payload header"],
];

/**
 * Is `lineNumber` inside a REM_BLOCK or STRING block? Scans the lines above.
 * @returns {"rem" | "string" | null}
 */
export function blockAt(doc, lineNumber) {
	let block = null;
	for (let n = 1; n < lineNumber; n++) {
		const text = doc.line(n).text.trim();
		const word = /^\S*/.exec(text)[0];
		if (block) {
			if (word === block.closer) block = null;
		} else if (word === "REM_BLOCK") {
			block = { kind: "rem", closer: "END_REM" };
		} else if (text === word && has(COMMANDS, word) && COMMANDS[word].group === "inject" && COMMANDS[word].block) {
			block = { kind: "string", closer: COMMANDS[word].block };
		}
	}
	return block && block.kind;
}

export function createCompletionSource(autocomplete) {
	const { snippetCompletion } = autocomplete;

	const commandOptions = Object.entries(COMMANDS).map(([label, spec]) => ({
		label,
		type: "keyword",
		detail: GROUP_LABEL[spec.group],
		info: spec.doc,
		boost: COMMON.has(label) ? 2 : spec.alias ? -2 : 0,
	}));
	const modifierOptions = Object.entries(MODIFIERS).map(([label, info]) => ({
		label,
		type: "type",
		detail: "modifier",
		info,
		boost: COMMON.has(label) ? 1 : label.includes("-") ? -3 : 0,
	}));
	const keyOptions = Object.entries(KEYS).map(([label, info]) => ({
		label,
		type: "constant",
		detail: "key",
		info,
		boost: COMMON.has(label) ? 1 : /^(KPAD_|F1[3-9]|F2)/.test(label) ? -2 : 0,
	}));
	const internalOptions = Object.entries(INTERNAL_VARS).map(([label, v]) => ({
		label,
		type: "variable",
		detail: "built-in",
		info: v.ro ? `${v.doc} (Read-only.)` : v.doc,
		boost: -1,
	}));
	const constantOptions = Object.entries(CONSTANTS).map(([label, info]) => ({ label, type: "constant", info }));
	const attackOptions = [
		...Object.entries(ATTACKMODE_FLAGS).map(([label, info]) => ({ label, type: "enum", info, boost: 1 })),
		...Object.entries(ATTACKMODE_PREFIXES).map(([label, info]) => ({ label, type: "property", info })),
		...Object.keys(ATTACKMODE_PREFIXES).map((p) => ({ label: `${p}RANDOM`, type: "property", info: `Random ${p.slice(0, -1)} on every run.`, boost: -1 })),
	];
	const snippetOptions = SNIPPETS.map(([template, label, info]) =>
		snippetCompletion(template, { label, type: "text", detail: "snippet", info, boost: 1 }),
	);

	function userOptions(state) {
		const { symbols } = analyze(state.doc);
		const vars = [...symbols.vars].map(([label, s]) => ({ label, type: "variable", detail: `VAR, line ${s.line}` }));
		const defines = [...symbols.defines].map(([label, s]) => ({
			label,
			type: "constant",
			detail: `DEFINE, line ${s.line}`,
			info: s.value ? `= ${s.value}` : undefined,
			boost: 1,
		}));
		const functions = [...symbols.functions].map(([name, s]) => ({
			label: `${name}()`,
			type: "function",
			detail: `FUNCTION, line ${s.line}`,
			boost: 1,
		}));
		return { vars, defines, functions };
	}

	const byPrefix = (word, options) => {
		if (word.startsWith("$")) return options.filter((o) => o.label.startsWith("$"));
		if (word.startsWith("#")) return options.filter((o) => o.label.startsWith("#"));
		return options.filter((o) => !o.label.startsWith("$"));
	};

	return function duckyCompletions(context) {
		const { state, pos } = context;
		const line = state.doc.lineAt(pos);
		const block = blockAt(state.doc, line.number);
		if (block === "rem") return null;

		const word = context.matchBefore(/[$#]?[A-Za-z0-9_-]*$/);
		if (!word || (word.from === word.to && !context.explicit)) return null;
		const lead = line.text.slice(0, word.from - line.from);
		const result = (options) => (options.length ? { from: word.from, options, validFor: /^[$#]?[A-Za-z0-9_-]*$/ } : null);

		if (block === "string") {
			return word.text.startsWith("#") ? result(userOptions(state).defines) : null;
		}

		const user = userOptions(state);

		// First word on the line: commands, keys, snippets, calls, assignments.
		if (/^\s*$/.test(lead)) {
			if (word.text.startsWith("$")) return result([...user.vars, ...internalOptions.filter((o) => !INTERNAL_VARS[o.label].ro)]);
			if (word.text.startsWith("#")) return result(user.defines);
			return result([...snippetOptions, ...commandOptions, ...modifierOptions, ...keyOptions, ...user.functions]);
		}

		const first = /^\s*(\S+)/.exec(lead)[1];
		const spec = has(COMMANDS, first) ? COMMANDS[first] : null;
		const exprOptions = () => byPrefix(word.text, [...user.vars, ...internalOptions, ...user.defines, ...constantOptions, ...user.functions]);

		if (first === "REM" || first === "REM_BLOCK") return null;
		if (spec && spec.group === "inject" && spec.args === "text") {
			return word.text.startsWith("#") ? result(user.defines) : null;
		}
		if (first === "ATTACKMODE") return result([...attackOptions, ...user.defines]);
		if (first === "HOLD" || first === "RELEASE" || has(MODIFIERS, first) || has(KEYS, first)) {
			return result([...modifierOptions, ...keyOptions, ...user.defines]);
		}
		if (first === "IF_DEFINED_TRUE" || first === "IF_NOT_DEFINED_TRUE") return result(user.defines);
		if (first === "INJECT_VAR" || first === "EXFIL") return result([...user.vars, ...internalOptions]);
		if (first === "FUNCTION" || first === "EXTENSION") return null;
		if (first === "VAR" && !lead.includes("=")) return null;
		if (first === "DEFINE" && /^\s*DEFINE\s+$/.test(lead)) return null;
		if (first === "ELSE" && /^\s*ELSE\s+$/.test(lead)) {
			return result([{ label: "IF", type: "keyword", info: "ELSE IF (condition) THEN" }]);
		}
		if (first === "IF" || first === "ELSE") {
			const then = { label: "THEN", type: "keyword", boost: 3 };
			return result(/\)\s*$/.test(lead) ? [then, ...exprOptions()] : exprOptions());
		}
		if (spec && spec.args === "none") return null;
		return result(exprOptions());
	};
}
