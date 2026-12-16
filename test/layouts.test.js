import assert from "node:assert/strict";
import { test } from "node:test";
import { LAYOUTS, ROWS } from "../src/layouts/data.js";
import { Keyboard, layoutById, layoutFromKl, klFromArray } from "../src/layouts/keyboard.js";
import { parse } from "../src/language/parser.js";
import { DryRun } from "../src/dryrun/interpreter.js";
import { parseFlipper } from "../src/flipper/parser.js";
import { FlipperRun } from "../src/flipper/interpreter.js";
import { keyboardFor, DUCKY_ENGINE, FLIPPER_ENGINE } from "../src/dryrun/engines.js";

const kb = (payload, target, style = "ducky") => new Keyboard({ payload: layoutById(payload), target: layoutById(target), style });

function events(r, max = 500) {
	const out = [];
	for (let i = 0; i < max; i++) {
		const s = r.next();
		if (s.done) break;
		out.push(s.event);
	}
	return out;
}
const typed = (evs) => evs.filter((e) => e.kind === "type").map((e) => e.text).join("");

/** A .kl file made from one of our own tables (so no GPL data in the tests). */
function klBytes(id) {
	const layout = layoutById(id);
	const bytes = new Uint8Array(256);
	for (const [ch, k] of layout.chars) {
		const c = ch.charCodeAt(0);
		if (c < 128) {
			bytes[c * 2] = k.usage;
			bytes[c * 2 + 1] = k.mods;
		}
	}
	return bytes;
}

test("every layout table has full rows", () => {
	for (const l of LAYOUTS) {
		for (const layer of ["base", "shift"]) {
			assert.equal(l[layer].length, ROWS.length, `${l.id} ${layer}`);
			l[layer].forEach((row, i) => assert.equal([...row].length, ROWS[i].length, `${l.id} ${layer} row ${i}`));
		}
		const built = layoutById(l.id);
		for (const ch of "abcxyz0123456789 ") assert.ok(built.chars.has(ch), `${l.id} can type ${JSON.stringify(ch)}`);
	}
});

test("same layout on both ends types text unchanged", () => {
	for (const l of LAYOUTS) {
		const k = kb(l.id, l.id);
		const { shown, missing } = k.type("Hello World 123", false);
		assert.equal(shown, "Hello World 123", l.id);
		assert.deepEqual(missing, []);
		assert.ok(k.same);
	}
});

test("a US payload on a German PC swaps y/z and moves symbols", () => {
	const k = kb("en-US", "de-DE");
	assert.equal(k.type("Hello World! y=z @ #/ -").shown, 'Hello World! zý " §- ß');
	assert.equal(k.same, false);
});

test("dead keys: the Ducky sends dead key + space, so ^ and ` come out alone", () => {
	const k = kb("de-DE", "de-DE");
	assert.equal(k.type("a^b `c´ é ê").shown, "a^b `c´ é ê");
	// The Flipper sends only the dead key, which joins with the next letter.
	assert.equal(kb("de-DE", "de-DE", "flipper").type("^ab").shown, "âb");
});

test("characters the payload layout lacks are reported", () => {
	assert.deepEqual(kb("en-US", "en-US").type("café").missing, ["é"]);
	assert.equal(kb("fr-FR", "fr-FR").type("héllo ê").shown, "héllo ê");
});

test("Caps Lock flips letters only", () => {
	assert.equal(kb("en-US", "en-US").type("Caps Test 1!", true).shown, "cAPS tEST 1!");
});

test("shortcuts are read by key position", () => {
	const k = kb("en-US", "fr-FR");
	assert.deepEqual(k.combo(["CTRL", "a"]), ["CTRL", "q"]);
	assert.deepEqual(k.combo(["GUI", "r"]), ["GUI", "r"]);
	assert.deepEqual(k.combo(["ALT", "F4"]), ["ALT", "F4"]);
});

test(".kl files load and match the layout they came from", () => {
	const bytes = klBytes("de-DE");
	const kl = layoutFromKl(bytes, "de-DE");
	assert.equal(kl.fromKl, true);
	const k = new Keyboard({ payload: kl, target: layoutById("de-DE"), style: "flipper" });
	assert.equal(k.same, true);
	assert.equal(k.type("Hallo, Welt! yz").shown, "Hallo, Welt! yz");
	assert.equal(new Keyboard({ payload: klFromArray(Array.from(bytes), "x"), target: layoutById("en-US"), style: "flipper" }).same, false);
	assert.throws(() => layoutFromKl(new Uint8Array(10)));
});

test("DryRun types through the layouts and explains the difference", () => {
	const src = "STRING yes@\nCTRL a\nSTRING café\n";
	const r = new DryRun(parse(src), { keyboard: keyboardFor(DUCKY_ENGINE, { duckyLayout: "en-US", targetLayout: "de-DE" }) });
	const evs = events(r);
	const t = evs.find((e) => e.kind === "type");
	assert.equal(t.text, 'zes"');
	assert.equal(t.sent, "yes@");
	assert.deepEqual(evs.find((e) => e.kind === "key").keys, ["CTRL", "a"]);
	assert.ok(evs.some((e) => e.kind === "log" && /no key for é/.test(e.text)));
	assert.ok(typed(evs).endsWith("caf"));
	// Without a keyboard nothing changes.
	assert.equal(typed(events(new DryRun(parse("STRING yes@\n"))))," yes@".trim());
});

test("FlipperRun uses its layout; ALTSTRING ignores it", () => {
	const settings = { flipperLayout: "en-US", targetLayout: "fr-FR" };
	const make = (src) => new FlipperRun(parseFlipper(src), { ...settings, keyboard: keyboardFor(FLIPPER_ENGINE, settings) });
	assert.equal(typed(events(make("STRING azerty\n"))), "qwerty");
	assert.equal(typed(events(make("ALTSTRING azerty\n"))), "azerty");
	// A key line types the layout's key for its first character, without Shift.
	const kev = events(make("q\n")).find((e) => e.kind === "type");
	assert.equal(kev.text, "a");
	// Matching layouts: no change.
	const same = { flipperLayout: "fr-FR", targetLayout: "fr-FR" };
	const r = new FlipperRun(parseFlipper("STRING azerty\n"), { ...same, keyboard: keyboardFor(FLIPPER_ENGINE, same) });
	assert.equal(typed(events(r)), "azerty");
});

test("a stored .kl setting is used by the Flipper engine", () => {
	const settings = { flipperLayout: "kl", flipperKl: { name: "de-DE", data: Array.from(klBytes("de-DE")) }, targetLayout: "de-DE" };
	const k = keyboardFor(FLIPPER_ENGINE, settings);
	assert.equal(k.payload.name, "de-DE");
	assert.equal(k.same, true);
	// A broken stored file falls back to US.
	assert.equal(keyboardFor(FLIPPER_ENGINE, { flipperLayout: "kl", flipperKl: { name: "x", data: [1, 2] } }).payload.id, "en-US");
	// The Ducky can't use .kl files.
	assert.equal(keyboardFor(DUCKY_ENGINE, { duckyLayout: "kl", flipperKl: settings.flipperKl }).payload.id, "en-US");
});
