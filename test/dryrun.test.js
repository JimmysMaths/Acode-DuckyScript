import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "../src/language/parser.js";
import { DryRun, describe } from "../src/dryrun/interpreter.js";

/** Run to the end, auto-continuing waits; returns { events, screen, end }. */
function dryRun(src, options = {}, { onWait } = {}) {
	const run = new DryRun(parse(src), options);
	const events = [];
	let screen = "";
	for (let s = run.next(); !s.done; s = run.next()) {
		const e = s.event;
		events.push(e);
		if (e.kind === "type") screen += e.text;
		if (e.kind === "key" && e.keys.join() === "ENTER") screen += "\n";
		if (e.kind === "wait") onWait?.(run, e);
	}
	return { run, events, screen, end: events.at(-1), logs: events.filter((e) => e.kind === "log").map((e) => e.text) };
}

test("types strings and presses keys, with simulated time from delays", () => {
	const { events, screen, end } = dryRun("DELAY 500\nGUI r\nDELAY 250\nSTRINGLN notepad\nSTRING hi\n");
	assert.equal(screen, "notepad\nhi");
	assert.deepEqual(
		events.map(describe),
		["Wait 500 ms", "Press GUI + r", "Wait 250 ms", 'Type "notepad"', "Press ENTER", 'Type "hi"', "Payload finished."],
	);
	assert.equal(end.reason, "done");
	assert.equal(end.t, 750);
	assert.equal(events[1].line, 2);
});

test("variables, WHILE loops and unsigned 16-bit maths", () => {
	const { screen } = dryRun(`VAR $I = 3
WHILE ($I > 0)
	STRING .
	$I = ($I - 1)
END_WHILE
VAR $W = (0 - 1)
IF ($W == 65535) THEN
	STRING wrap
END_IF
IF ((2 ^ 3) == 8) THEN
	STRING pow
END_IF
`);
	assert.equal(screen, "...wrappow");
});

test("functions return values; DEFINEs expand in expressions and text", () => {
	const { screen, end } = dryRun(`DEFINE #TARGET world
DEFINE #LIMIT 2
FUNCTION TWICE()
	RETURN (#LIMIT * 2)
END_FUNCTION
IF (TWICE() == 4) THEN
	STRING hello #TARGET
END_IF
`);
	assert.equal(screen, "hello world");
	assert.equal(end.reason, "done");
});

test("ELSE IF picks the right branch for the chosen host OS", () => {
	const src = "IF ($_OS == WINDOWS) THEN\nSTRING win\nELSE IF ($_OS == LINUX) THEN\nSTRING linux\nELSE\nSTRING other\nEND_IF\n";
	assert.equal(dryRun(src, { os: "WINDOWS" }).screen, "win");
	assert.equal(dryRun(src, { os: "LINUX" }).screen, "linux");
	assert.equal(dryRun(src, { os: "MACOS" }).screen, "other");
});

test("OS-detection code cannot override the OS chosen in settings", () => {
	const { screen, logs } = dryRun("$_OS = LINUX\nIF ($_OS == WINDOWS) THEN\nSTRING still windows\nEND_IF\n", { os: "WINDOWS" });
	assert.equal(screen, "still windows");
	assert.match(logs.join(), /keeps the host OS from Settings/);
});

test("STRING blocks: STRING joins trimmed lines, STRINGLN presses ENTER after each", () => {
	assert.equal(dryRun("STRING\n  a\n  b\nEND_STRING\n").screen, "ab");
	assert.equal(dryRun("STRINGLN\n  one\n  two\nEND_STRINGLN\n").screen, "one\ntwo\n");
});

test("DEFAULT_DELAY applies after each command; REPEAT repeats the previous line", () => {
	const { events, screen } = dryRun("DEFAULT_DELAY 100\nSTRING a\nREPEAT 2\n");
	assert.equal(screen, "aaa");
	assert.equal(events.filter((e) => e.kind === "delay").length, 3);
	assert.equal(events.at(-1).t, 300);
});

test("lock keys toggle host state; WAIT_FOR_CAPS_* waits only when needed", () => {
	const waits = [];
	const { run } = dryRun("CAPSLOCK\nWAIT_FOR_CAPS_ON\nWAIT_FOR_CAPS_OFF\n", { capsLock: false }, { onWait: (_, e) => waits.push(e.what) });
	assert.deepEqual(waits, ["caps-off"]); // caps is already on after CAPSLOCK, so only the OFF wait pauses
	assert.equal(run.host.caps, false);
});

test("button: WAIT_FOR_BUTTON_PRESS pauses, BUTTON_DEF runs on a press", () => {
	const src = "BUTTON_DEF\nSTRING pressed!\nEND_BUTTON\nWAIT_FOR_BUTTON_PRESS\nSTRING a\nSTRING b\n";
	let pressedDuringRun = false;
	const run = new DryRun(parse(src));
	let screen = "";
	for (let s = run.next(); !s.done; s = run.next()) {
		if (s.event.kind === "type") screen += s.event.text;
		if (s.event.kind === "wait") assert.equal(s.event.what, "button");
		if (s.event.kind === "type" && s.event.text === "a" && !pressedDuringRun) {
			pressedDuringRun = run.pressButton();
		}
	}
	assert.equal(screen, "apressed!b");
	assert.equal(run.internals.$_BUTTON_PUSH_RECEIVED, 1);
});

test("ATTACKMODE: VID/PID reported byte-swapped and the mode as a bitmask (Hak5 test suite)", () => {
	const { run, logs } = dryRun("ATTACKMODE HID STORAGE VID_05AC PID_021E\n");
	assert.equal(run.internals.$_CURRENT_VID, 0xac05);
	assert.equal(run.internals.$_CURRENT_PID, 0x1e02);
	assert.equal(run.internals.$_CURRENT_ATTACKMODE, 3);
	assert.deepEqual(logs, []);
	const off = dryRun("ATTACKMODE OFF\nSTRING lost\n");
	assert.match(off.logs.join(), /target would not receive them/);
});

test("STOP_PAYLOAD and RESTART_PAYLOAD", () => {
	assert.equal(dryRun("STRING a\nSTOP_PAYLOAD\nSTRING b\n").end.reason, "stopped");
	const restarted = dryRun("STRING x\nRESTART_PAYLOAD\n", { maxRestarts: 2 });
	assert.equal(restarted.screen, "xxx");
	assert.equal(restarted.end.reason, "limit");
});

test("runaway loops end the run instead of freezing, even with an empty body", () => {
	assert.equal(dryRun("WHILE TRUE\nEND_WHILE\n", { maxSteps: 5000 }).end.reason, "limit");
	assert.equal(dryRun("WHILE TRUE\nDELAY 1\nEND_WHILE\n", { maxSteps: 5000 }).end.reason, "limit");
});

test("random values repeat for the same seed and stay in range", () => {
	const src = "$_RANDOM_MIN = 5\n$_RANDOM_MAX = 7\nVAR $I = 0\nWHILE ($I < 50)\nVAR $R = $_RANDOM_INT\nIF (($R < 5) || ($R > 7)) THEN\nSTRING bad\nEND_IF\n$I = ($I + 1)\nEND_WHILE\nRANDOM_LETTER\nRANDOM_NUMBER\n";
	const a = dryRun(src, { seed: 42 });
	assert.ok(!a.screen.includes("bad"));
	assert.equal(a.screen, dryRun(src, { seed: 42 }).screen);
	assert.match(a.screen, /^[A-Za-z][0-9]$/);
});

test("mistakes are reported in the log without stopping the run", () => {
	const { logs, screen, end } = dryRun("LED_RED\nSTRING still running\nDELAY $MISSING\n");
	assert.match(logs[0], /Skipped unknown command: LED_RED/);
	assert.match(logs[1], /\$MISSING has no value/);
	assert.equal(screen, "still running");
	assert.equal(end.reason, "done");
});

test("Hak5 docs: no BUTTON_DEF means the button enters arming mode; RESET; DELAY minimum; trailing spaces", () => {
	const run = new DryRun(parse("STRING a \nDELAY 5\nINJECT_MOD\nHOLD SHIFT\nRESET\nWHILE TRUE\nDELAY 100\nEND_WHILE\n"));
	const events = [];
	for (let i = 0; i < 50; i++) {
		if (i === 20) run.pressButton();
		const s = run.next();
		if (s.done) break;
		events.push(s.event);
	}
	assert.deepEqual(events.filter((e) => e.kind === "type").map((e) => e.text), ["a"]);
	assert.equal(events.find((e) => e.kind === "delay").ms, 20);
	assert.ok(events.some((e) => e.kind === "release" && e.text === undefined && e.keys[0] === "all keys"));
	const end = events.at(-1);
	assert.equal(end.kind, "end");
	assert.equal(end.reason, "stopped");
	assert.match(end.text, /arming mode/);
	assert.equal(run.internals.$_CURRENT_ATTACKMODE, 2);
});
