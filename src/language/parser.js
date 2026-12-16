/**
 * DuckyScript 3.0 parser.
 *
 * Pure JavaScript, no editor dependencies: used by the linter and
 * autocomplete now, and by a dry-run interpreter later (it walks `body`).
 *
 * parse(source) -> {
 *   body:        Statement[]   syntax tree (blocks nest via `body`/`branches`)
 *   diagnostics: Diagnostic[]  { from, to, severity: "error"|"warning"|"info", message }
 *   symbols:     { defines, vars, functions, extensions }  Map<name, { line, from, to }>
 * }
 *
 * Offsets refer to the text with line endings normalized to "\n", which is
 * what CodeMirror's `state.doc.toString()` returns.
 */
import {
	ATTACKMODE_FLAGS,
	ATTACKMODE_PREFIXES,
	BINARY_PRECEDENCE,
	COMMANDS,
	CONSTANTS,
	INTERNAL_VARS,
	KEYS,
	MODIFIERS,
	has,
	isKeyName,
} from "./spec.js";

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const VAR_NAME = /^\$[A-Za-z_][A-Za-z0-9_]*$/;
const DEFINE_NAME = /^#?[A-Za-z0-9_][A-Za-z0-9_-]*$/;
const UINT16_MAX = 0xffff;

/** Common mistakes seen in real payloads. */
const MISSPELLINGS = {
	LED_RED: "LED_R",
	LED_GREEN: "LED_G",
	EXIT: "STOP_PAYLOAD",
	WAIT: "DELAY",
	SLEEP: "DELAY",
	PRINT: "STRING",
	TYPE: "STRING",
	SCROLLOCK: "SCROLLLOCK",
};

const STRING_FAMILY = new Set(
	Object.keys(COMMANDS).filter((name) => COMMANDS[name].group === "inject" && !name.startsWith("END_")),
);

/* ------------------------------------------------------------------ */
/* Line classification                                                 */
/* ------------------------------------------------------------------ */

/**
 * Split into lines and mark which ones are code, comment, or the inside of
 * a REM_BLOCK / STRING block. The highlighter does the same thing line by line.
 */
function classifyLines(text) {
	const raw = text.split("\n");
	const lines = [];
	let offset = 0;
	/** @type {null | { kind: "rem" | "string", closer: string, opener: number }} */
	let block = null;
	const unclosed = [];

	for (let i = 0; i < raw.length; i++) {
		const content = raw[i];
		const indent = content.length - content.trimStart().length;
		const trimmed = content.trim();
		const word = /^\S*/.exec(trimmed)[0];
		const line = { index: i, from: offset, to: offset + content.length, content, indent, trimmed, kind: "code" };
		offset += content.length + 1;

		if (block) {
			if (word === block.closer) {
				line.kind = "closer";
				line.closes = block;
				block = null;
			} else {
				line.kind = block.kind === "rem" ? "rem-body" : "string-body";
				line.block = block;
			}
		} else if (!trimmed) {
			line.kind = "blank";
		} else if (word === "REM") {
			line.kind = "rem";
		} else if (word === "REM_BLOCK") {
			line.kind = "rem-open";
			block = { kind: "rem", closer: "END_REM", opener: i };
		} else if (STRING_FAMILY.has(word) && trimmed === word) {
			line.kind = "string-open";
			block = { kind: "string", closer: COMMANDS[word].block, opener: i, command: word, lines: [] };
			line.block = block;
		}
		if (line.kind === "string-body") line.block.lines.push(content);
		lines.push(line);
	}
	if (block) unclosed.push(block);
	return { lines, unclosed };
}

/* ------------------------------------------------------------------ */
/* Expressions                                                         */
/* ------------------------------------------------------------------ */

const OPERATORS = ["==", "!=", "<=", ">=", "<<", ">>", "&&", "||", "+", "-", "*", "/", "%", "^", "&", "|", "<", ">", "!", "(", ")", "="];

/** Tokenize an expression. `base` is the document offset of `src[0]`. */
export function tokenizeExpression(src, base = 0) {
	const tokens = [];
	const errors = [];
	let i = 0;
	while (i < src.length) {
		const ch = src[i];
		if (ch === " " || ch === "\t") {
			i++;
			continue;
		}
		const rest = src.slice(i);
		let m;
		if ((m = /^0[xX][0-9a-fA-F]+|^\d+/.exec(rest))) {
			tokens.push({ type: "num", text: m[0], from: base + i, to: base + i + m[0].length });
		} else if ((m = /^\$[A-Za-z_][A-Za-z0-9_]*/.exec(rest))) {
			tokens.push({ type: "var", text: m[0], from: base + i, to: base + i + m[0].length });
		} else if ((m = /^#[A-Za-z0-9_][A-Za-z0-9_-]*/.exec(rest))) {
			tokens.push({ type: "define", text: m[0], from: base + i, to: base + i + m[0].length });
		} else if ((m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest))) {
			tokens.push({ type: "ident", text: m[0], from: base + i, to: base + i + m[0].length });
		} else {
			const op = OPERATORS.find((o) => rest.startsWith(o));
			if (!op) {
				errors.push({ from: base + i, to: base + i + 1, message: `Unexpected character '${ch}' in expression.` });
				i++;
				continue;
			}
			tokens.push({ type: "op", text: op, from: base + i, to: base + i + op.length });
			m = [op];
		}
		i += m[0].length;
	}
	return { tokens, errors };
}

const PRECEDENCE = new Map();
BINARY_PRECEDENCE.forEach((ops, level) => ops.forEach((op) => PRECEDENCE.set(op, level + 1)));

/**
 * Parse an expression into a tree:
 *   { type: "num", value } | { type: "bool", value } | { type: "const", name }
 *   { type: "var", name } | { type: "define", name } | { type: "call", name }
 *   { type: "ident", name } | { type: "unary", op, arg } | { type: "binary", op, left, right }
 * Every node has { from, to }. Returns { expr, errors }.
 */
export function parseExpression(src, base = 0) {
	const { tokens, errors } = tokenizeExpression(src, base);
	let pos = 0;
	const end = base + src.length;
	const peek = () => tokens[pos];
	const fail = (message, at = peek()) => {
		errors.push({ from: at ? at.from : end, to: at ? at.to : end, message });
		throw errors;
	};

	function primary() {
		const tok = tokens[pos++];
		if (!tok) fail("Expression is incomplete.", null);
		switch (tok.type) {
			case "num": {
				const value = tok.text.toLowerCase().startsWith("0x") ? parseInt(tok.text, 16) : parseInt(tok.text, 10);
				return { type: "num", value, from: tok.from, to: tok.to };
			}
			case "var":
				return { type: "var", name: tok.text, from: tok.from, to: tok.to };
			case "define":
				return { type: "define", name: tok.text, from: tok.from, to: tok.to };
			case "ident": {
				if (peek()?.text === "(") {
					pos++;
					if (peek()?.text !== ")") fail("Functions take no arguments: expected ')'.");
					const close = tokens[pos++];
					return { type: "call", name: tok.text, from: tok.from, to: close.to };
				}
				if (tok.text === "TRUE" || tok.text === "FALSE")
					return { type: "bool", value: tok.text === "TRUE", from: tok.from, to: tok.to };
				if (has(CONSTANTS, tok.text)) return { type: "const", name: tok.text, from: tok.from, to: tok.to };
				return { type: "ident", name: tok.text, from: tok.from, to: tok.to };
			}
			case "op":
				if (tok.text === "(") {
					const inner = binary(0);
					const close = tokens[pos++];
					if (close?.text !== ")") fail("Missing ')'.", close || null);
					return { ...inner, from: tok.from, to: close.to, parens: true };
				}
				if (tok.text === "!" || tok.text === "-") {
					const arg = primary();
					return { type: "unary", op: tok.text, arg, from: tok.from, to: arg.to };
				}
				fail(`Unexpected '${tok.text}'.`, tok);
		}
		return fail("Unexpected token.", tok);
	}

	function binary(minPrec) {
		let left = primary();
		for (;;) {
			const tok = peek();
			const prec = tok && tok.type === "op" ? PRECEDENCE.get(tok.text) : undefined;
			if (prec === undefined || prec <= minPrec) break;
			pos++;
			const right = binary(prec);
			left = { type: "binary", op: tok.text, left, right, from: left.from, to: right.to };
		}
		return left;
	}

	if (errors.length) return { expr: null, errors };
	if (!tokens.length) return { expr: null, errors: [{ from: base, to: end, message: "Expected an expression." }] };
	try {
		const expr = binary(0);
		if (pos < tokens.length) {
			const extra = tokens[pos];
			const hint = extra.text === "=" ? " Use == to compare." : "";
			fail(`Unexpected '${extra.text}' after expression.${hint}`, extra);
		}
		return { expr, errors };
	} catch {
		return { expr: null, errors };
	}
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function editDistance(a, b) {
	const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
	for (let j = 1; j <= b.length; j++) dp[0][j] = j;
	for (let i = 1; i <= a.length; i++)
		for (let j = 1; j <= b.length; j++)
			dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
	return dp[a.length][b.length];
}

/** Closest known command/key/function name, for "did you mean" hints. */
export function suggest(word, extra = []) {
	const upper = word.toUpperCase();
	let best = null;
	let bestScore = Infinity;
	for (const name of [...Object.keys(COMMANDS), ...Object.keys(MODIFIERS), ...extra]) {
		const d = editDistance(upper, name.toUpperCase());
		if (d < bestScore) {
			best = name;
			bestScore = d;
		}
	}
	return bestScore <= Math.max(1, Math.floor(upper.length / 4)) ? best : null;
}

/* ------------------------------------------------------------------ */
/* Parser                                                              */
/* ------------------------------------------------------------------ */

export function parse(source) {
	const text = String(source ?? "").replace(/\r\n?/g, "\n");
	const { lines, unclosed } = classifyLines(text);
	const diagnostics = [];
	const symbols = { defines: new Map(), vars: new Map(), functions: new Map(), extensions: new Map() };

	const report = (from, to, severity, message) => diagnostics.push({ from, to: Math.max(to, from + 1), severity, message });
	const at = (line, col, len) => [line.from + col, line.from + col + len];

	for (const block of unclosed) {
		const opener = lines[block.opener];
		const name = block.kind === "rem" ? "REM_BLOCK" : block.command;
		report(opener.from + opener.indent, opener.to, "error", `${name} is never closed: add ${block.closer}.`);
	}

	/* Pass 1: declarations, so use-before-declare and forward calls resolve. */
	for (const line of lines) {
		if (line.kind !== "code") continue;
		const m = /^(DEFINE|VAR|FUNCTION|EXTENSION)\s+(\S+?)(?=\s|\(|=|$)/.exec(line.trimmed);
		if (!m) continue;
		const [, kind, name] = m;
		const col = line.indent + line.trimmed.indexOf(name, kind.length);
		const entry = { line: line.index + 1, from: line.from + col, to: line.from + col + name.length };
		if (kind === "DEFINE") entry.value = line.trimmed.slice(line.trimmed.indexOf(name, kind.length) + name.length).trim();
		const table = { DEFINE: symbols.defines, VAR: symbols.vars, FUNCTION: symbols.functions, EXTENSION: symbols.extensions }[kind];
		if (kind === "DEFINE" && table.has(name)) {
			report(entry.from, entry.to, "warning", `${name} is already defined on line ${table.get(name).line}.`);
		}
		if (kind === "FUNCTION" && table.has(name)) {
			report(entry.from, entry.to, "error", `Function ${name}() is already defined on line ${table.get(name).line}.`);
		}
		if (!table.has(name)) table.set(name, entry);
	}

	const isDefine = (name) => symbols.defines.has(name);

	/** Check names used inside an expression tree. */
	function checkExpr(node) {
		if (!node) return;
		switch (node.type) {
			case "var":
				if (node.name.startsWith("$_")) {
					if (!has(INTERNAL_VARS, node.name))
						report(node.from, node.to, "warning", `${node.name} is not a known internal variable.`);
				} else if (!symbols.vars.has(node.name)) {
					report(node.from, node.to, "error", `${node.name} is not declared. Declare it with VAR ${node.name} = 0.`);
				}
				break;
			case "define":
				if (!isDefine(node.name)) report(node.from, node.to, "error", `${node.name} is not defined. Add DEFINE ${node.name} value.`);
				break;
			case "call":
				if (!symbols.functions.has(node.name)) report(node.from, node.to, "error", `Unknown function ${node.name}().`);
				break;
			case "ident":
				if (!isDefine(node.name)) {
					const hint = symbols.vars.has(`$${node.name}`) ? ` Did you mean $${node.name}?` : "";
					report(node.from, node.to, "error", `Unknown name ${node.name}.${hint}`);
				}
				break;
			case "num":
				if (node.value > UINT16_MAX)
					report(node.from, node.to, "warning", `${node.value} is larger than 65535; variables are unsigned 16-bit.`);
				break;
			case "unary":
				checkExpr(node.arg);
				break;
			case "binary":
				checkExpr(node.left);
				checkExpr(node.right);
				break;
		}
	}

	/** Parse and check an expression located at `col` on `line`. */
	function expression(line, col, src) {
		const { expr, errors } = parseExpression(src, line.from + col);
		for (const e of errors) report(e.from, e.to, "error", e.message);
		checkExpr(expr);
		return expr;
	}

	/* Pass 2: build the tree. */
	const root = { type: "program", body: [] };
	/** @type {{ node: any, body: any[], opener: string, closer: string, line: any }[]} */
	const stack = [{ node: root, body: root.body, opener: "", closer: "", line: null }];
	const top = () => stack[stack.length - 1];
	const inFunction = () => stack.some((f) => f.opener === "FUNCTION");
	let pendingInjectMod = false;
	/** Compile-time IF_DEFINED_TRUE frames: lines are kept only while every frame is active. */
	const pp = [];
	const ppActive = () => pp.every((f) => f.active);

	/** Handle IF_DEFINED_TRUE / IF_NOT_DEFINED_TRUE / ELSE_DEFINED / END_IF_DEFINED. */
	function preprocessor(line, word, rest, restCol) {
		const [wFrom, wTo] = at(line, line.indent, word.length);
		if (word === "IF_DEFINED_TRUE" || word === "IF_NOT_DEFINED_TRUE") {
			let isTrue = false;
			if (!rest) report(wFrom, wTo, "error", `${word} needs a DEFINE name.`);
			else if (!isDefine(rest)) report(line.from + restCol, line.to, "error", `${rest} is not defined. Add DEFINE ${rest} TRUE.`);
			else isTrue = symbols.defines.get(rest).value === "TRUE";
			const negate = word === "IF_NOT_DEFINED_TRUE";
			pp.push({ line, word, cond: isTrue !== negate, active: isTrue !== negate, sawElse: false });
		} else if (word === "ELSE_DEFINED") {
			const f = pp[pp.length - 1];
			if (!f) report(wFrom, wTo, "error", "ELSE_DEFINED without IF_DEFINED_TRUE / IF_NOT_DEFINED_TRUE.");
			else if (f.sawElse) report(wFrom, wTo, "error", "This IF_DEFINED_TRUE already has an ELSE_DEFINED.");
			else {
				f.sawElse = true;
				f.active = !f.cond;
			}
		} else if (!pp.pop()) {
			report(wFrom, wTo, "error", "END_IF_DEFINED has no matching IF_DEFINED_TRUE.");
		}
	}

	function open(line, opener, node, bodyKey = "body") {
		node[bodyKey] ||= [];
		top().body.push(node);
		stack.push({ node, body: node[bodyKey], opener, closer: COMMANDS[opener].block, line });
	}

	function close(line, word) {
		const idx = stack.map((f) => f.closer).lastIndexOf(word);
		const [from, to] = at(line, line.indent, word.length);
		if (idx <= 0) {
			report(from, to, "error", `${word} has no matching opening command.`);
			return;
		}
		while (stack.length - 1 > idx) {
			const f = stack.pop();
			report(f.line.from + f.line.indent, f.line.to, "error", `${f.opener} on line ${f.line.index + 1} is never closed: add ${f.closer} before line ${line.index + 1}.`);
		}
		const f = stack.pop();
		f.node.endLine = line.index + 1;
	}

	const base = (line, type, extra = {}) => ({ type, line: line.index + 1, from: line.from + line.indent, to: line.to, ...extra });

	for (const line of lines) {
		if (line.kind !== "code" && !ppActive()) continue;
		switch (line.kind) {
			case "blank":
			case "rem":
			case "rem-open":
			case "rem-body":
			case "string-body":
				continue;
			case "closer":
				if (line.closes.kind === "string") {
					const b = line.closes;
					const opener = lines[b.opener];
					top().body.push(base(opener, "string", { command: b.command, newline: b.command.startsWith("STRINGLN"), block: true, lines: b.lines, endLine: line.index + 1 }));
				}
				continue;
			case "string-open":
				if (unclosed.includes(line.block)) continue; // already reported
				continue; // node emitted at the closer, once its lines are known
		}

		const { trimmed, indent } = line;
		const wm = /^[^\s(]+/.exec(trimmed);
		const word = wm ? wm[0] : trimmed;
		const restRaw = trimmed.slice(word.length);
		const rest = restRaw.trim();
		const restCol = indent + word.length + (restRaw.length - restRaw.trimStart().length);
		const [wFrom, wTo] = at(line, indent, word.length);
		const spec = has(COMMANDS, word) ? COMMANDS[word] : null;

		if (spec && spec.group === "flow" && /DEFINED/.test(word)) {
			preprocessor(line, word, rest, restCol);
			continue;
		}
		if (!ppActive()) continue;

		if (pendingInjectMod) {
			pendingInjectMod = false;
			if (!trimmed.split(/\s+/).some((w) => has(MODIFIERS, w)))
				report(wFrom, line.to, "warning", "The line after INJECT_MOD should use a modifier, e.g. GUI or HOLD CONTROL.");
		}

		/* Assignment: $X = expr */
		if (word.startsWith("$")) {
			const m = /^(\$[A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)\s*(.*)$/.exec(trimmed);
			if (!m) {
				report(wFrom, line.to, "error", "Expected an assignment: $NAME = expression.");
				continue;
			}
			const [, name, value] = m;
			const nameTo = line.from + indent + name.length;
			if (name.startsWith("$_")) {
				if (!has(INTERNAL_VARS, name)) report(wFrom, nameTo, "warning", `${name} is not a known internal variable.`);
				else if (INTERNAL_VARS[name].ro) report(wFrom, nameTo, "warning", `${name} is set by the device; assigning it has no lasting effect.`);
			} else if (!symbols.vars.has(name)) {
				report(wFrom, nameTo, "error", `${name} is not declared. Use VAR ${name} = … first.`);
			}
			const valueCol = indent + trimmed.length - value.length;
			const expr = expression(line, valueCol, value);
			top().body.push(base(line, "assign", { name, expr }));
			continue;
		}

		/* Function call statement: NAME() */
		if (!spec && /^[A-Za-z_][A-Za-z0-9_]*\s*\(\s*\)$/.test(trimmed)) {
			const name = word;
			if (!symbols.functions.has(name)) report(wFrom, wTo, "error", `Unknown function ${name}(). Define it with FUNCTION ${name}().`);
			top().body.push(base(line, "call", { name }));
			continue;
		}

		/* Key combo line: GUI r, CTRL ALT DELETE, ENTER, ... */
		if (!spec && isKeyName(word) && !(word.length === 1 && rest)) {
			const keys = trimmed.split(/\s+/);
			let col = indent;
			for (const k of keys) {
				col = trimmed.indexOf(k, col - indent) + indent;
				if (!isKeyName(k) && !isDefine(k)) report(line.from + col, line.from + col + k.length, "error", `Unknown key ${k}.`);
				col += k.length;
			}
			top().body.push(base(line, "keys", { keys }));
			continue;
		}

		if (!spec) {
			if (isDefine(word)) {
				top().body.push(base(line, "define-ref", { name: word, args: rest }));
				continue;
			}
			const upper = word.toUpperCase();
			if (word.startsWith("#") || word.startsWith("//")) {
				report(wFrom, line.to, "error", "DuckyScript comments start with REM.");
			} else if (has(MISSPELLINGS, word)) {
				report(wFrom, wTo, "error", `Unknown command ${word}. Did you mean ${MISSPELLINGS[word]}?`);
			} else if (has(COMMANDS, upper) || has(MODIFIERS, upper) || has(KEYS, upper)) {
				report(wFrom, wTo, "error", `Commands are case-sensitive: write ${upper}.`);
			} else {
				const fns = [...symbols.functions.keys()].map((f) => `${f}()`);
				const guess = suggest(word, fns) || suggest(`${word}()`, fns);
				report(wFrom, wTo, "error", `Unknown command ${word}.${guess ? ` Did you mean ${guess}?` : ""}`);
			}
			top().body.push(base(line, "unknown", { text: trimmed }));
			continue;
		}

		/* Generic argument checks */
		const takesNone = spec.args === "none";
		if (takesNone && rest && !(word.startsWith("END_") && rest === "()")) {
			report(line.from + restCol, line.to, "warning", `${word} takes no arguments.`);
		}
		if (!takesNone && !rest && !spec.optionalArgs && spec.args !== "text") {
			report(wFrom, wTo, "error", `${word} needs an argument.`);
		}

		switch (word) {
			case "STRING":
			case "STRINGLN":
			case "STRING_POWERSHELL":
			case "STRINGLN_POWERSHELL":
			case "STRING_BASH":
			case "STRINGLN_BASH":
				top().body.push(base(line, "string", { command: word, newline: word.startsWith("STRINGLN"), block: false, text: restRaw.replace(/^[ \t]/, "") }));
				if (restRaw.trim() && /[ \t]+$/.test(line.content)) {
					const trail = /[ \t]+$/.exec(line.content)[0].length;
					report(line.to - trail, line.to, "warning", `Trailing spaces after ${word} are not typed (Hak5 docs). Add a SPACE line, or start the next STRING with the space.`);
				}
				break;

			case "DELAY":
			case "DEFAULT_DELAY":
			case "DEFAULTDELAY":
			case "REPEAT":
				if (word === "REPEAT" && /^\S+\s+\S/.test(rest)) {
					report(line.from + restCol, line.to, "error", `REPEAT repeats the previous line. Put the command on its own line first, then REPEAT ${rest.split(/\s+/)[0]}.`);
					break;
				}
				if (rest) top().body.push(base(line, (spec.alias || word).toLowerCase(), { expr: expression(line, restCol, rest) }));
				if (word === "DELAY" && /^\d+$/.test(rest) && Number(rest) < 20)
					report(line.from + restCol, line.to, "info", "The shortest DELAY on the USB Rubber Ducky is 20 ms.");
				break;

			case "DEFINE": {
				const m = /^(\S+)\s*(.*)$/.exec(rest);
				if (!m) break;
				const [, name, value] = m;
				if (!DEFINE_NAME.test(name)) report(line.from + restCol, line.from + restCol + name.length, "error", `Invalid DEFINE name ${name}.`);
				else if (!name.startsWith("#")) report(line.from + restCol, line.from + restCol + name.length, "info", `Tip: start DEFINE names with # (#${name}) so they stand out.`);
				top().body.push(base(line, "define", { name, value }));
				break;
			}

			case "VAR": {
				const m = /^(\S+?)\s*(=\s*(.*))?$/.exec(rest);
				if (!m) break;
				const [, name, hasValue, value] = m;
				const nameFrom = line.from + restCol;
				if (!VAR_NAME.test(name)) {
					report(nameFrom, nameFrom + name.length, "error", `Variable names start with $ and use letters, digits and _: VAR $${name.replace(/^\$/, "")} = 0.`);
					break;
				}
				if (name.startsWith("$_")) report(nameFrom, nameFrom + name.length, "warning", "Names starting with $_ are reserved for internal variables.");
				let expr = null;
				if (!hasValue) report(nameFrom, nameFrom + name.length, "warning", `Give ${name} a starting value: VAR ${name} = 0.`);
				else if (!value.trim()) report(line.to - 1, line.to, "error", "Expected a value after =.");
				else expr = expression(line, indent + trimmed.length - value.length, value);
				top().body.push(base(line, "var", { name, expr }));
				break;
			}

			case "FUNCTION": {
				const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*\)$/.exec(rest);
				if (!m) report(line.from + restCol, line.to, "error", "Expected FUNCTION NAME() (functions take no parameters).");
				if (inFunction()) report(wFrom, wTo, "error", "Functions cannot be defined inside another FUNCTION.");
				open(line, "FUNCTION", base(line, "function", { name: m ? m[1] : rest }));
				break;
			}

			case "EXTENSION": {
				const m = /^([A-Za-z_][A-Za-z0-9_]*)(\s*\(\s*\))?$/.exec(rest);
				if (!m) report(line.from + restCol, line.to, "error", "Expected EXTENSION NAME.");
				open(line, "EXTENSION", base(line, "extension", { name: m ? m[1] : rest }));
				break;
			}

			case "RETURN":
				if (inFunction()) {
					top().body.push(base(line, "return", { expr: rest ? expression(line, restCol, rest) : null }));
				} else if (rest) {
					report(wFrom, line.to, "error", "RETURN with a value only works inside a FUNCTION.");
				} else {
					top().body.push(base(line, "keys", { keys: ["RETURN"] }));
				}
				break;

			case "IF": {
				const cond = conditionWithThen(line, word, rest, restCol);
				const node = base(line, "if", { branches: [{ cond, line: line.index + 1, body: [] }], elseBody: null });
				top().body.push(node);
				stack.push({ node, body: node.branches[0].body, opener: "IF", closer: "END_IF", line });
				break;
			}

			case "ELSE": {
				const frame = top();
				if (frame.opener !== "IF") {
					report(wFrom, wTo, "error", "ELSE without a matching IF.");
					break;
				}
				if (frame.node.elseBody) {
					report(wFrom, wTo, "error", `This IF already has an ELSE (line ${frame.node.elseLine}).`);
					break;
				}
				const m = /^IF\b\s*/.exec(rest);
				if (m) {
					const cond = conditionWithThen(line, "ELSE IF", rest.slice(m[0].length), restCol + m[0].length);
					const branch = { cond, line: line.index + 1, body: [] };
					frame.node.branches.push(branch);
					frame.body = branch.body;
				} else {
					if (rest) report(line.from + restCol, line.to, "error", "Expected ELSE or ELSE IF (condition) THEN.");
					frame.node.elseBody = [];
					frame.node.elseLine = line.index + 1;
					frame.body = frame.node.elseBody;
				}
				break;
			}

			case "WHILE": {
				const src = rest.replace(/\s+THEN$/, "");
				if (src !== rest) report(line.to - 4, line.to, "warning", "WHILE does not use THEN.");
				const cond = rest ? expression(line, restCol, src) : null;
				open(line, "WHILE", base(line, "while", { cond }));
				break;
			}

			case "BUTTON_DEF":
				open(line, "BUTTON_DEF", base(line, "button"));
				break;

			case "END_IF":
			case "END_WHILE":
			case "END_FUNCTION":
			case "END_EXTENSION":
			case "END_BUTTON":
				close(line, word);
				break;

			case "END_REM":
			case "END_STRING":
			case "END_STRINGLN":
				report(wFrom, wTo, "error", `${word} has no matching opening command.`);
				break;

			case "HOLD":
			case "RELEASE": {
				const keys = rest ? rest.split(/\s+/) : [];
				for (const k of keys) {
					if (!isKeyName(k) && !isDefine(k)) {
						const col = restCol + rest.indexOf(k);
						report(line.from + col, line.from + col + k.length, "error", `Unknown key ${k}.`);
					}
				}
				top().body.push(base(line, word.toLowerCase(), { keys }));
				break;
			}

			case "INJECT_MOD":
				pendingInjectMod = true;
				top().body.push(base(line, "command", { name: word, args: rest }));
				break;

			case "INJECT_VAR":
			case "EXFIL": {
				const expr = rest ? expression(line, restCol, rest) : null;
				if (expr && expr.type !== "var") report(line.from + restCol, line.to, "error", `${word} takes a single $variable.`);
				top().body.push(base(line, "command", { name: word, args: rest, expr }));
				break;
			}

			case "ATTACKMODE": {
				let col = restCol;
				const opts = rest.split(/\s+/).filter(Boolean);
				const hasOpt = (p) => opts.some((o) => o.startsWith(p));
				if (hasOpt("VID_") !== hasOpt("PID_"))
					report(line.from + restCol, line.to, "warning", "VID_ and PID_ must be used together.");
				const ids = ["MAN_", "PROD_", "SERIAL_"].filter(hasOpt);
				if (ids.length && ids.length < 3)
					report(line.from + restCol, line.to, "warning", "MAN_, PROD_ and SERIAL_ must be used together (all three).");
				for (const opt of opts) {
					col = trimmed.indexOf(opt, col - indent) + indent;
					const ok =
						has(ATTACKMODE_FLAGS, opt) ||
						Object.keys(ATTACKMODE_PREFIXES).some((p) => opt.startsWith(p) && opt.length > p.length) ||
						isDefine(opt);
					if (!ok) report(line.from + col, line.from + col + opt.length, "error", `Unknown ATTACKMODE option ${opt}. Use HID, STORAGE, SERIAL, OFF or VID_/PID_/MAN_/PROD_/SERIAL_ values.`);
					else if (/^(VID|PID)_/.test(opt) && !/^(VID|PID)_(RANDOM|CLONE|[0-9A-Fa-f]{4})$/.test(opt) && !isDefine(opt))
						report(line.from + col, line.from + col + opt.length, "warning", `${opt.slice(0, 3)} should be 4 hex digits (e.g. ${opt.slice(0, 4)}05AC) or ${opt.slice(0, 4)}RANDOM.`);
					col += opt.length;
				}
				top().body.push(base(line, "command", { name: word, args: rest }));
				break;
			}

			default:
				top().body.push(base(line, "command", { name: spec.alias || word, args: rest }));
		}
	}

	while (stack.length > 1) {
		const f = stack.pop();
		report(f.line.from + f.line.indent, f.line.to, "error", `${f.opener} on line ${f.line.index + 1} is never closed: add ${f.closer}.`);
	}

	for (const f of pp) {
		report(f.line.from + f.line.indent, f.line.to, "error", `${f.word} on line ${f.line.index + 1} is never closed: add END_IF_DEFINED.`);
	}

	function conditionWithThen(line, label, src, col) {
		const m = /\s*\bTHEN$/.exec(src);
		if (!m) report(line.from + col, line.to, "warning", `${label} should end with THEN.`);
		const cond = m ? src.slice(0, m.index) : src;
		if (!cond.trim()) {
			report(line.from + line.indent, line.to, "error", `${label} needs a condition.`);
			return null;
		}
		return expression(line, col, cond);
	}

	diagnostics.sort((a, b) => a.from - b.from);
	return { body: root.body, diagnostics, symbols };
}

