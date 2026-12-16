import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFlipper, parseKeyLine } from "../src/flipper/parser.js";
import { FlipperRun } from "../src/flipper/interpreter.js";
import { folderKind, isBadUsbPath } from "../src/editor/autoMode.js";

const messages = (src) => parseFlipper(src).diagnostics.map((d) => d.message);

function run(src, opts = {}, until = 500) {
	const r = new FlipperRun(parseFlipper(src), opts);
	const events = [];
	for (let i = 0; i < until; i++) {
		const s = r.next();
		if (s.done) break;
		events.push(s.event);
	}
	return { run: r, events, typed: events.filter((e) => e.kind === "type").map((e) => e.text).join(""), end: events.at(-1) };
}

test("a normal Flipper script is clean", () => {
	const src = "ID 046D:C31C Logitech:Keyboard\nREM hi\nDEFAULT_DELAY 50\nDELAY 500\nGUI r\nCTRL-ALT DELETE\nCTRL SHIFT ESC\nALT F4\nSTRINGLN notepad\nSTRING_DELAY 10\nSTRING x\nTAB\nREPEAT 3\nHOLD SHIFT\nRELEASE SHIFT\nMEDIA VOLUME_UP\nGLOBE a\nSYSRQ b\nALTCHAR 64\nALTSTRING hi\nMOUSEMOVE 10 -5\nMOUSE_SCROLL -3\nLEFTCLICK\nHOLD LEFTCLICK\nRELEASE LEFTCLICK\nWAIT_FOR_BUTTON_PRESS\nGUI\nF24\na\n";
	assert.deepEqual(messages(src), []);
});

test("key lines are read like the firmware: modifiers, then a key name or the first character", () => {
	assert.deepEqual(parseKeyLine("CTRL-ALT DELETE"), { mods: ["CTRL", "ALT"], key: "DELETE", rest: "DELETE" });
	assert.deepEqual(parseKeyLine("WINDOWS r"), { mods: ["GUI"], char: "r", rest: "r" });
	assert.equal(parseKeyLine("SHIFTY").char, "S"); // not a modifier: S + rest
	assert.deepEqual(parseKeyLine("GUI").mods, ["GUI"]);
});

test("explains what the Flipper really does with mistakes", () => {
	assert.match(messages("IF ($X == 1) THEN\n")[0], /DuckyScript 3\.0.*press 'i'/);
	assert.match(messages("VAR $X = 1\n")[0], /DuckyScript 3\.0/);
	assert.match(messages("COMMAND SPACE\n")[0], /no COMMAND or OPTION modifier.*'c'/);
	assert.match(messages("string hi\n")[0], /case-sensitive.*STRING/);
	assert.match(messages("INJECT_MOD\n")[0], /isn't needed/);
	assert.match(messages("STRING\n")[0], /types "TRING"/);
	assert.match(messages("DELAY 0\n")[0], /DELAY 0 stops the script/);
	assert.match(messages("DELAY $X\n")[0], /plain number/);
	assert.match(messages("GUI r\nREPEAT 37 TAB\n")[0], /TAB" is ignored.*REPEAT 36/);
	assert.match(messages("DELAY 500ms\n")[0], /reads 500 and ignores "ms"/);
	assert.match(messages("CTRL-ALT DEL\n")[0], /Unknown key DEL.*CTRL\+ALT\+'d'/);
	assert.match(messages("A\n")[0], /presses 'a'.*STRING A/);
	assert.match(messages("!\n")[0], /presses '1'/);
	assert.match(messages("STRING hi \n")[0], /Trailing spaces/);
	assert.match(messages("REM x\nID 1:2\n")[0], /first line/);
	assert.match(messages("RELEASE SHIFT\n")[0], /no key held/);
	assert.match(messages("MEDIA LOUDER\n")[0], /Unknown media key/);
	assert.match(messages("STRING é\n")[0], /can't type: é/);
});

test("timing follows the firmware: DEFAULT_DELAY after every line, STRING_DELAY once, REPEAT", () => {
	const { events, typed, end } = run("DEFAULT_DELAY 100\nREM x\nDELAY 500\nSTRING_DELAY 10\nSTRING abc\nSTRING de\nTAB\nREPEAT 2\n");
	assert.equal(typed, "abcde");
	assert.equal(events.filter((e) => e.kind === "key" && e.keys[0] === "TAB").length, 3);
	// DEFAULT_DELAY line 100, REM 100, DELAY 500+100, STRING_DELAY 100, "abc" 3×10+100,
	// "de" 100 (no string delay any more), TAB 100, REPEAT line 100, 2 repeats × 100
	assert.equal(end.t, 1530);
	assert.equal(end.reason, "done");
});

test("errors stop the script like the device does", () => {
	assert.equal(run("STRING a\nDELAY 0\nSTRING b\n").end.reason, "error");
	assert.equal(run("STRING a\nDELAY 0\nSTRING b\n").typed, "a");
	const held = run("HOLD a\nHOLD b\nHOLD c\nHOLD d\nHOLD e\nHOLD f\n");
	assert.equal(held.end.reason, "error");
	assert.match(held.end.text, /Too many keys/);
	assert.match(run("RELEASE a\n").end.text, /No keys are held/);
});

test("unknown words press their first key, lowercase; OK waits and OK mid-run stops", () => {
	assert.equal(run("IF ($X) THEN\nA\n").typed, "ia");
	const w = run("STRING a\nWAIT_FOR_BUTTON_PRESS\nSTRING b\n");
	assert.ok(w.events.some((e) => e.kind === "wait" && e.what === "button"));
	assert.equal(w.typed, "ab");
	const r = new FlipperRun(parseFlipper("STRING a\nSTRING b\n"));
	r.next();
	r.pressButton();
	const rest = [];
	for (let s = r.next(); !s.done; s = r.next()) rest.push(s.event);
	assert.equal(rest.at(-1).reason, "stopped");
});

test("ALTCHAR / ALTSTRING turn Num Lock on first", () => {
	const { events, run: r } = run("ALTCHAR 64\n", { numLock: false });
	assert.deepEqual(events[0].keys, ["NUMLOCK"]);
	assert.equal(r.host.num, true);
});

test("badusb folder detection", () => {
	assert.ok(isBadUsbPath({ uri: "/sdcard/badusb/test.txt" }));
	assert.ok(isBadUsbPath({ uri: "content://com.android.externalstorage.documents/tree/primary%3AFlipper%2Fbadusb%2Fa.txt" }));
	assert.ok(isBadUsbPath({ uri: "file:///storage/emulated/0/BadUSB/x.TXT" }));
	assert.ok(!isBadUsbPath({ uri: "/sdcard/badusb/sub/a.txt" }));
	assert.ok(!isBadUsbPath({ uri: "/sdcard/notbadusb/a.txt" }));
	assert.ok(!isBadUsbPath({ uri: "/sdcard/badusb/a.ducky" }));
	// Rubber Ducky folders
	assert.equal(folderKind({ uri: "/sdcard/ducky/a.txt" }), "ducky");
	assert.equal(folderKind({ uri: "/sdcard/Payload/Rickroll.TXT" }), "ducky");
	assert.equal(folderKind({ uri: "content://com.android.externalstorage.documents/tree/primary%3ADocuments/document/primary%3ADocuments%2FDucky%2Fx.txt" }), "ducky");
	assert.equal(folderKind({ uri: "/sdcard/badusb/a.txt" }), "badusb");
	assert.equal(folderKind({ uri: "/sdcard/payloads/a.txt" }), null);
	assert.equal(folderKind({ uri: "/sdcard/myducky/a.txt" }), null);
	assert.equal(folderKind({ uri: "/sdcard/ducky/sub/a.txt" }), null);
	assert.equal(folderKind({ uri: "/sdcard/notes/a.txt" }), null);
});
