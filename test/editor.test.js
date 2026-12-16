/**
 * Runs the editor features through real CodeMirror (same major versions as
 * Acode 1.13.8), without a browser.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import * as autocomplete from "@codemirror/autocomplete";
import * as language from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { highlightTree, tags, tagHighlighter } from "@lezer/highlight";
import { createCompletionSource } from "../src/editor/completion.js";
import { createDuckyLanguage } from "../src/editor/highlight.js";
import { lintState } from "../src/editor/lint.js";

const ducky = createDuckyLanguage(language);

/** Returns [text, tagName] pairs for the highlighted tokens of `doc`. */
function highlight(doc) {
	const state = EditorState.create({ doc, extensions: [ducky] });
	const tree = language.ensureSyntaxTree(state, doc.length, 5000);
	const names = new Map();
	for (const [name, tag] of Object.entries(tags)) if (typeof tag !== "function") names.set(tag, name);
	const highlighter = tagHighlighter(
		[...names].map(([tag, name]) => ({ tag, class: name })),
	);
	const out = [];
	highlightTree(tree, highlighter, (from, to, cls) => out.push([doc.slice(from, to), cls]));
	return out;
}

const tagOf = (doc, text) => highlight(doc).find(([t]) => t === text)?.[1];

test("highlighting: commands, keys, variables, defines", () => {
	const doc = "DEFINE #WAIT 500\nVAR $COUNT = 0x10\nGUI r\nDELAY #WAIT\nIF ($_OS == WINDOWS) THEN\nEND_IF\nFOO\n";
	assert.equal(tagOf(doc, "DEFINE"), "definitionKeyword");
	assert.equal(tagOf(doc, "#WAIT"), "macroName");
	assert.equal(tagOf(doc, "$COUNT"), "variableName");
	assert.equal(tagOf(doc, "0x10"), "number");
	assert.equal(tagOf(doc, "GUI"), "modifier");
	assert.equal(tagOf(doc, "r"), "atom");
	assert.equal(tagOf(doc, "IF"), "controlKeyword");
	assert.equal(tagOf(doc, "$_OS"), "variableName");
	assert.equal(tagOf(doc, "WINDOWS"), "atom");
	assert.equal(tagOf(doc, "FOO"), "invalid");
});

test("highlighting: STRING text is a string, even if it looks like code", () => {
	const doc = "STRING IF $x == 1 THEN REM #NAME\n";
	const tokens = highlight(doc);
	assert.equal(tokens[0][0], "STRING");
	assert.equal(tokens[0][1], "keyword");
	assert.ok(tokens.slice(1).every(([t, c]) => c === "string" || (t === "#NAME" && c === "macroName")), JSON.stringify(tokens));
});

test("highlighting: REM_BLOCK and STRING blocks span lines", () => {
	const doc = "REM_BLOCK\nIF TRUE THEN\nEND_REM\nSTRINGLN\nGUI r\nEND_STRINGLN\nENTER\n";
	assert.equal(tagOf(doc, "IF TRUE THEN"), "blockComment");
	assert.equal(tagOf(doc, "GUI r"), "string");
	assert.equal(tagOf(doc, "END_STRINGLN"), "keyword");
	assert.equal(tagOf(doc, "ENTER"), "atom");
});

test("indentation follows blocks", () => {
	const doc = "IF TRUE THEN\nSTRING a\nELSE\nWHILE TRUE\nDELAY 1\nEND_WHILE\nEND_IF\n";
	const state = EditorState.create({ doc, extensions: [ducky, language.indentUnit.of("\t")] });
	const indentAt = (n) => language.getIndentation(state, state.doc.line(n).from);
	assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(indentAt), [0, 4, 0, 4, 8, 4, 0]);
});

async function complete(doc, { explicit = false } = {}) {
	const pos = doc.indexOf("|");
	const text = doc.replace("|", "");
	const state = EditorState.create({ doc: text, selection: { anchor: pos } });
	const source = createCompletionSource(autocomplete);
	const result = await source(new autocomplete.CompletionContext(state, pos, explicit));
	return result ? result.options.map((o) => o.label) : [];
}

test("completion: commands and snippets at line start", async () => {
	const labels = await complete("STR|");
	assert.ok(labels.includes("STRING"));
	assert.ok(labels.includes("STRINGLN block"));
});

test("completion: keys after a modifier, options after ATTACKMODE", async () => {
	assert.ok((await complete("GUI ESC|")).includes("ESCAPE"));
	const attack = await complete("ATTACKMODE H|");
	assert.ok(attack.includes("HID"));
	assert.ok(attack.includes("VID_RANDOM"));
});

test("completion: your variables, defines and functions in expressions", async () => {
	const doc = "DEFINE #LIMIT 5\nVAR $COUNT = 0\nFUNCTION STEP()\nEND_FUNCTION\nIF ($|";
	const vars = await complete(doc);
	assert.ok(vars.includes("$COUNT"));
	assert.ok(vars.includes("$_CAPSLOCK_ON"));
	assert.ok(!vars.includes("#LIMIT"), "$ prefix shows only variables");
	assert.ok((await complete(doc.replace("$|", "#|"))).includes("#LIMIT"));
	assert.ok((await complete(doc.replace("($|", "(ST|"))).includes("STEP()"));
	assert.ok((await complete("VAR $A = 1\nIF ($A == 1) TH|")).includes("THEN"));
});

test("completion: nothing inside comments or typed text, except #DEFINES", async () => {
	assert.deepEqual(await complete("REM STR|"), []);
	assert.deepEqual(await complete("STRING hel|"), []);
	assert.deepEqual(await complete("REM_BLOCK\nSTR|\nEND_REM"), []);
	assert.deepEqual(await complete("DEFINE #URL x\nSTRINGLN\ncurl #U|\nEND_STRINGLN"), ["#URL"]);
});

test("lint: diagnostics are clamped and labelled", () => {
	const state = EditorState.create({ doc: "IF TRUE THEN" });
	const [d] = lintState(state);
	assert.equal(d.source, "DuckyScript");
	assert.equal(d.severity, "error");
	assert.ok(d.to <= state.doc.length);
});

test("snippets: fields are visited in the intended order", () => {
	// Regression: CodeMirror reads ${10} as field number 10, which jumped the cursor there first.
	const src = createCompletionSource(autocomplete);
	// Acode enables multiple selections (cm/baseExtensions.ts), which linked fields need.
	const state = EditorState.create({ doc: "WHILE", selection: { anchor: 5 }, extensions: EditorState.allowMultipleSelections.of(true) });
	const result = src(new autocomplete.CompletionContext(state, 5, true));
	const option = result.options.find((o) => o.label === "WHILE counter loop");
	let tr;
	const fakeView = { state, dispatch: (t) => (tr = t) };
	option.apply(fakeView, option, result.from, 5);
	const after = tr.state;
	assert.equal(after.doc.toString(), "VAR $i = 0\nWHILE ($i < 10)\n  \n  $i = ($i + 1)\nEND_WHILE");
	// first field = every copy of the counter name, selected together
	assert.deepEqual(after.selection.ranges.map((r) => after.sliceDoc(r.from, r.to)), ["i", "i", "i", "i"]);
});

test("completion descriptions never cover the list on narrow screens", async () => {
	const { _positionInfo: positionInfo } = await import("../src/editor/completionInfo.js");
	const tooltip = () => {
		const classes = new Set();
		return { offsetHeight: 200, offsetWidth: 300, classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) }, classes };
	};
	const rect = (left, top, right, bottom) => ({ left, top, right, bottom });
	// Phone: the list fills the width, so the description goes inside the selected row.
	let t = tooltip();
	let r = positionInfo(null, rect(40, 500, 340, 700), rect(40, 500, 340, 530), rect(0, 0, 150, 80), rect(0, 0, 360, 800), t);
	assert.match(r.style, /display: none/);
	assert.ok(t.classes.has("ds-inline-info"));
	// Wide screen: room on the right, the box floats beside the list as usual.
	t = tooltip();
	r = positionInfo(null, rect(40, 500, 340, 700), rect(40, 520, 340, 550), rect(0, 0, 250, 80), rect(0, 0, 1200, 800), t);
	assert.equal(r.class, "cm-completionInfo-right");
	assert.match(r.style, /top: 20px/);
	assert.ok(!t.classes.has("ds-inline-info"));
	// Only room on the left.
	r = positionInfo(null, rect(800, 500, 1100, 700), rect(800, 500, 1100, 530), rect(0, 0, 250, 80), rect(0, 0, 1150, 800), tooltip());
	assert.equal(r.class, "cm-completionInfo-left");
});
