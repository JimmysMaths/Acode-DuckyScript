/**
 * DuckyScript syntax highlighting and auto-indent, as a CodeMirror 6
 * StreamLanguage. Token names are @lezer/highlight tag names, so colours
 * follow whatever editor theme is active in Acode.
 *
 * `cm` is { language } where language = @codemirror/language. It is passed in
 * (instead of imported) so the plugin uses Acode's own CodeMirror instance.
 */
import { COMMANDS, CONSTANTS, KEYS, MODIFIERS, ATTACKMODE_FLAGS, ATTACKMODE_PREFIXES, has } from "../language/spec.js";

const OPENERS = new Set(["IF", "WHILE", "FUNCTION", "EXTENSION", "BUTTON_DEF", "IF_DEFINED_TRUE", "IF_NOT_DEFINED_TRUE"]);
const CLOSERS = new Set(["END_IF", "END_WHILE", "END_FUNCTION", "END_EXTENSION", "END_BUTTON", "END_IF_DEFINED"]);
const MIDDLES = new Set(["ELSE", "ELSE_DEFINED"]);
const CONTROL = new Set([...OPENERS, ...CLOSERS, ...MIDDLES, "RETURN", "THEN"]);
const DEFINITION = new Set(["VAR", "DEFINE"]);

const DEFINE_REF = /^#[A-Za-z0-9_][A-Za-z0-9_-]*/;

export function startState() {
	return {
		block: null, // { kind: "rem" | "string", closer }
		mode: null, // what the rest of the line is: text | expr | keys | attack | define | raw
		depth: 0, // nesting level, for indentation
		first: true, // next token is the first on the line
		argIndex: 0,
	};
}

function copyState(s) {
	return { ...s, block: s.block && { ...s.block } };
}

/** Tokens inside STRING text: highlight #DEFINE references, the rest is string. */
function textToken(stream) {
	if (stream.match(DEFINE_REF)) return "macroName";
	if (!stream.match(/^[^#]+/)) stream.next();
	return "string";
}

function exprToken(stream, state) {
	if (stream.match(/^\$_[A-Za-z0-9_]+/)) return "variableName.special";
	if (stream.match(/^\$[A-Za-z_][A-Za-z0-9_]*/)) {
		const def = state.mode === "vardef" && state.argIndex++ === 0;
		return def ? "variableName.definition" : "variableName";
	}
	if (stream.match(DEFINE_REF)) return "macroName";
	if (stream.match(/^0[xX][0-9a-fA-F]+/) || stream.match(/^\d+/)) return "number";
	const word = stream.match(/^[A-Za-z_][A-Za-z0-9_]*/);
	if (word) {
		const w = word[0];
		if (w === "TRUE" || w === "FALSE") return "bool";
		if (w === "THEN" || w === "IF") return "controlKeyword";
		if (stream.match(/^\s*\(\s*\)/, false)) return "variableName.function";
		if (has(CONSTANTS, w)) return "atom";
		return "macroName"; // bare DEFINE name, e.g. PRINT_INT
	}
	if (stream.match(/^(==|!=|<=|>=|<<|>>|&&|\|\||[=+\-*/%^&|<>!])/)) return "operator";
	if (stream.match(/^[()]/)) return "paren";
	stream.next();
	return null;
}

function keyToken(stream) {
	const word = stream.match(/^\S+/);
	if (!word) {
		stream.next();
		return null;
	}
	const w = word[0];
	if (has(MODIFIERS, w)) return "modifier";
	if (has(KEYS, w) || w.length === 1) return "atom";
	if (DEFINE_REF.test(w)) return "macroName";
	return "invalid";
}

function attackToken(stream) {
	const word = stream.match(/^\S+/);
	if (!word) {
		stream.next();
		return null;
	}
	const w = word[0];
	if (has(ATTACKMODE_FLAGS, w)) return "atom";
	if (Object.keys(ATTACKMODE_PREFIXES).some((p) => w.startsWith(p))) return "propertyName";
	return "macroName";
}

/** First word of a line. Sets `state.mode` for the rest of the line. */
function commandToken(stream, state) {
	// Function definition / call: NAME()
	if (stream.match(/^[A-Za-z_][A-Za-z0-9_]*(?=\s*\(\s*\)\s*$)/)) {
		state.mode = "expr";
		return "variableName.function";
	}
	if (stream.match(/^\$_[A-Za-z0-9_]+/)) {
		state.mode = "expr";
		return "variableName.special";
	}
	if (stream.match(/^\$[A-Za-z_][A-Za-z0-9_]*/)) {
		state.mode = "expr";
		return "variableName";
	}
	const m = stream.match(/^[^\s(]+/);
	if (!m) {
		stream.next();
		return null;
	}
	const word = m[0];
	const rest = stream.string.slice(stream.pos).trim();

	if (word === "REM") {
		stream.skipToEnd();
		return "comment";
	}
	if (word === "REM_BLOCK") {
		stream.skipToEnd();
		state.block = { kind: "rem", closer: "END_REM" };
		return "blockComment";
	}

	const spec = has(COMMANDS, word) ? COMMANDS[word] : null;
	if (spec) {
		if (spec.group === "inject" && spec.block) {
			if (!rest) state.block = { kind: "string", closer: spec.block };
			state.mode = "text";
			state.argIndex = 0;
			return "keyword";
		}
		if (OPENERS.has(word)) state.depth++;
		if (CLOSERS.has(word)) state.depth = Math.max(0, state.depth - 1);
		if (word === "FUNCTION" || word === "EXTENSION") state.mode = "fndef";
		else if (word === "VAR") state.mode = "vardef";
		else if (word === "DEFINE") state.mode = "define";
		else if (spec.args === "keys") state.mode = "keys";
		else if (spec.args === "attack") state.mode = "attack";
		else state.mode = "expr";
		if (CONTROL.has(word)) return "controlKeyword";
		if (DEFINITION.has(word)) return "definitionKeyword";
		return "keyword";
	}
	if (has(MODIFIERS, word)) {
		state.mode = "keys";
		return "modifier";
	}
	if (has(KEYS, word) || (word.length === 1 && !rest)) {
		state.mode = "keys";
		return "atom";
	}
	if (DEFINE_REF.test(word)) {
		state.mode = "raw";
		return "macroName";
	}
	state.mode = "raw";
	return "invalid";
}

export function token(stream, state) {
	if (stream.sol()) {
		state.first = true;
		state.mode = null;
		state.argIndex = 0;
	}

	if (state.block) {
		if (stream.sol()) {
			const closer = new RegExp(`^\\s*${state.block.closer}(?=\\s|$)`);
			if (stream.match(closer)) {
				const kind = state.block.kind;
				state.block = null;
				state.first = false;
				state.mode = "raw";
				return kind === "rem" ? "blockComment" : "keyword";
			}
		}
		if (state.block.kind === "rem") {
			stream.skipToEnd();
			return "blockComment";
		}
		return textToken(stream);
	}

	if (state.mode === "text") {
		// STRING uses exactly one separator space; everything after it is literal text.
		if (state.argIndex++ === 0 && stream.eat(" ")) return null;
		return textToken(stream);
	}
	if (stream.eatSpace()) return null;

	if (state.first) {
		state.first = false;
		return commandToken(stream, state);
	}

	switch (state.mode) {
		case "keys":
			return keyToken(stream);
		case "attack":
			return attackToken(stream);
		case "fndef":
			if (stream.match(/^[A-Za-z_][A-Za-z0-9_]*/)) return "variableName.function.definition";
			break;
		case "define":
			if (state.argIndex++ === 0 && stream.match(/^\S+/)) return "macroName.definition";
			if (stream.match(/^(TRUE|FALSE)\b/)) return "bool";
			if (stream.match(/^(0[xX][0-9a-fA-F]+|\d+)\s*$/)) return "number";
			if (stream.match(/^\(.*\)\s*$/, false)) {
				state.mode = "expr"; // DEFINE #ALL_OFF (($_CAPSLOCK_ON == FALSE) && …)
				return exprToken(stream, state);
			}
			stream.skipToEnd();
			return "string";
		case "raw":
			stream.skipToEnd();
			return null;
	}
	return exprToken(stream, state);
}

/** Indentation for a new line, from the nesting depth reached so far. */
export function indent(state, textAfter, cx) {
	if (state.block) return null; // inside REM_BLOCK / STRING block: keep as typed
	const first = (/^\s*(\S+)/.exec(textAfter) || [])[1] || "";
	const dedent = CLOSERS.has(first) || MIDDLES.has(first) ? 1 : 0;
	return Math.max(0, state.depth - dedent) * cx.unit;
}

export const streamSpec = {
	name: "duckyscript",
	startState,
	copyState,
	token,
	indent,
	languageData: {
		commentTokens: { line: "REM" },
		// Re-indent a line as soon as it becomes END_IF / ELSE / … so it lines up.
		indentOnInput: /^\s*(END_[A-Z_]+|ELSE(_DEFINED)?)$/,
	},
};

/** Build the StreamLanguage using the given @codemirror/language module. */
export function createDuckyLanguage(language, extraLanguageData = {}) {
	return language.StreamLanguage.define({
		...streamSpec,
		languageData: { ...streamSpec.languageData, ...extraLanguageData },
	});
}
