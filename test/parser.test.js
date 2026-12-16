import assert from "node:assert/strict";
import { test } from "node:test";
import { parse, parseExpression } from "../src/language/parser.js";

const messages = (src, severity = "error") =>
	parse(src)
		.diagnostics.filter((d) => !severity || d.severity === severity)
		.map((d) => d.message);

const clean = (src) => assert.deepEqual(messages(src, null).filter((m) => !m.startsWith("Tip:")), []);

test("a typical payload is clean", () => {
	clean(`REM Title: demo
DEFINE #DELAY_MS 500
ATTACKMODE HID STORAGE VID_05AC PID_021E MAN_TEST PROD_TEST SERIAL_1337
DELAY 2000
GUI r
DELAY #DELAY_MS
STRINGLN powershell
VAR $COUNT = 3
WHILE ($COUNT > 0)
	STRING .
	$COUNT = ($COUNT - 1)
END_WHILE
FUNCTION CHECK()
	IF ($_CAPSLOCK_ON == TRUE) THEN
		RETURN TRUE
	ELSE IF ($_NUMLOCK_ON) THEN
		RETURN FALSE
	ELSE
		CAPSLOCK
	END_IF
END_FUNCTION
IF (CHECK() == TRUE) THEN
	CTRL ALT DELETE
END_IF
HOLD SHIFT
RELEASE SHIFT
STRINGLN
	line one
	line two
END_STRINGLN
REM_BLOCK
	IF this is ignored
END_REM
`);
});

test("CRLF and bare CR line endings parse the same", () => {
	const src = "VAR $A = 1\nIF ($A == 1) THEN\nSTRING ok\nEND_IF\n";
	assert.deepEqual(messages(src.replace(/\n/g, "\r\n")), []);
	assert.deepEqual(messages(src.replace(/\n/g, "\r")), []);
});

test("unclosed and mismatched blocks", () => {
	assert.match(messages("IF TRUE THEN\nSTRING x\n")[0], /IF on line 1 is never closed: add END_IF/);
	assert.match(messages("WHILE TRUE\nEND_IF\n").join("\n"), /END_IF has no matching/);
	assert.match(messages("STRINGLN\nhello\n")[0], /STRINGLN is never closed: add END_STRINGLN/);
	assert.match(messages("REM_BLOCK\nnotes\n")[0], /REM_BLOCK is never closed/);
	const nested = messages("FUNCTION F()\nIF TRUE THEN\nEND_FUNCTION\n");
	assert.match(nested[0], /IF on line 2 is never closed: add END_IF before line 3/);
});

test("ELSE rules", () => {
	assert.match(messages("ELSE\n")[0], /ELSE without a matching IF/);
	assert.match(messages("IF TRUE THEN\nELSE\nELSE\nEND_IF\n")[0], /already has an ELSE \(line 2\)/);
	assert.match(messages("IF TRUE THEN\nELSE IF\nEND_IF\n")[0], /ELSE IF needs a condition/);
});

test("variables, defines and functions must exist", () => {
	assert.match(messages("$X = 1\n")[0], /\$X is not declared/);
	assert.match(messages("DELAY #WAIT\n")[0], /#WAIT is not defined/);
	assert.match(messages("MISSING()\n")[0], /Unknown function MISSING\(\)/);
	assert.match(messages("VAR $A = 1\nIF (A == 1) THEN\nEND_IF\n")[0], /Did you mean \$A\?/);
	// declarations later in the file still count (functions are often defined below)
	assert.deepEqual(messages("LATER()\nFUNCTION LATER()\nEND_FUNCTION\n"), []);
	// bare DEFINE names are allowed in expressions
	assert.deepEqual(messages("DEFINE MODE 1\nVAR $M = MODE\n"), []);
});

test("unknown commands get helpful hints", () => {
	assert.match(messages("LED_RED\n")[0], /Did you mean LED_R\?/);
	assert.match(messages("string hello\n")[0], /case-sensitive: write STRING/);
	assert.match(messages("FUNCTION FAIL()\nEND_FUNCTION\nFAILED\n")[0], /Did you mean FAIL\(\)\?/);
	assert.match(messages("# a comment\n")[0], /comments start with REM/);
	assert.match(messages("REPEAT 4 TAB\n")[0], /REPEAT repeats the previous line/);
	assert.match(messages("GUI banana\n")[0], /Unknown key banana/);
	assert.match(messages("ATTACKMODE KEYBOARD\n")[0], /Unknown ATTACKMODE option KEYBOARD/);
});

test("IF_DEFINED_TRUE keeps only the active branch, like the compiler", () => {
	// The ELSE IF branches live inside a compile-time block (from Hak5's hello_os extension).
	const src = (flag) => `DEFINE #EXTRA ${flag}
IF ($_OS == WINDOWS) THEN
	STRING win
IF_DEFINED_TRUE #EXTRA
	ELSE IF ($_OS == LINUX) THEN
		STRING linux
END_IF_DEFINED
ELSE
	STRING other
END_IF
`;
	for (const flag of ["TRUE", "FALSE"]) assert.deepEqual(messages(src(flag)), [], flag);
	const on = parse(src("TRUE")).body.find((s) => s.type === "if");
	const off = parse(src("FALSE")).body.find((s) => s.type === "if");
	assert.equal(on.branches.length, 2);
	assert.equal(off.branches.length, 1);
	assert.match(messages("IF_DEFINED_TRUE #NOPE\nEND_IF_DEFINED\n")[0], /#NOPE is not defined/);
	assert.match(messages("DEFINE #A TRUE\nIF_DEFINED_TRUE #A\n")[0], /never closed: add END_IF_DEFINED/);
});

test("RETURN is a statement in functions and a key elsewhere", () => {
	assert.deepEqual(messages("RETURN\n"), []);
	assert.match(messages("RETURN 1\n")[0], /only works inside a FUNCTION/);
	const fn = parse("FUNCTION F()\nRETURN 1\nEND_FUNCTION\n").body[0];
	assert.equal(fn.body[0].type, "return");
});

test("expressions: precedence, hex, errors", () => {
	const { expr } = parseExpression("1 + 2 * 3 == 7 && TRUE");
	assert.equal(expr.op, "&&");
	assert.equal(expr.left.op, "==");
	assert.equal(expr.left.left.right.op, "*");
	assert.equal(parseExpression("0x00FF").expr.value, 255);
	assert.equal(parseExpression("2 ^ 3 * 2").expr.left.op, "^"); // ^ is exponent: binds tighter than *
	assert.match(parseExpression("($A == 1").errors[0].message, /Missing '\)'/);
	assert.match(parseExpression("$A = 1").errors[0].message, /Use == to compare/);
	assert.match(messages("VAR $BIG = 70000\n", "warning")[0], /larger than 65535/);
});

test("the syntax tree is ready for an interpreter", () => {
	const { body } = parse("VAR $I = 0\nWHILE ($I < 2)\nSTRINGLN hi\n$I = ($I + 1)\nEND_WHILE\nGUI r\n");
	assert.deepEqual(
		body.map((s) => s.type),
		["var", "while", "keys"],
	);
	assert.deepEqual(
		body[1].body.map((s) => s.type),
		["string", "assign"],
	);
	assert.equal(body[1].body[0].text, "hi");
	assert.equal(body[1].body[0].newline, true);
	assert.deepEqual(body[2].keys, ["GUI", "r"]);
});

test("diagnostic offsets point at the right text", () => {
	const src = "VAR $A = 1\n  $B = 2\n";
	const d = parse(src).diagnostics[0];
	assert.equal(src.slice(d.from, d.to), "$B");
});

test("STRING keeps text exactly, including leading spaces after the first", () => {
	const s = parse("STRING   indented\n").body[0];
	assert.equal(s.text, "  indented");
	assert.equal(parse("STRING if x = 1 then\n").diagnostics.length, 0);
});

test("OS detection may assign $_OS and reset the request counter (Hak5 OS_DETECT extension)", () => {
	clean("$_HOST_CONFIGURATION_REQUEST_COUNT = 0\nIF ($_HOST_CONFIGURATION_REQUEST_COUNT > 2) THEN\n$_OS = WINDOWS\nEND_IF\n");
});

test("checks from the Hak5 docs: trailing spaces, short DELAY, ATTACKMODE ID sets", () => {
	const msgs = (src) => parse(src).diagnostics.map((d) => d.message);
	assert.match(msgs("STRING cd \n")[0], /Trailing spaces after STRING are not typed/);
	assert.deepEqual(msgs("STRING cd\nSTRINGLN  a b\n"), []);
	assert.match(msgs("DELAY 10\n")[0], /shortest DELAY/);
	assert.deepEqual(msgs("DELAY 20\n"), []);
	assert.match(msgs("ATTACKMODE HID VID_05AC\n")[0], /VID_ and PID_ must be used together/);
	assert.match(msgs("ATTACKMODE HID MAN_A PROD_B\n")[0], /all three/);
	assert.deepEqual(msgs("ATTACKMODE HID STORAGE SERIAL VID_RANDOM PID_RANDOM\n"), []);
	assert.match(msgs("SCROLLOCK\n")[0], /Did you mean SCROLLLOCK/);
});
