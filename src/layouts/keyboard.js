/**
 * Keyboard layouts for the dry run.
 *
 * A keystroke is { usage, mods }: a HID key code and the modifier byte
 * (0x01 Ctrl, 0x02 Shift, 0x04 Alt, 0x08 GUI, 0x40 right Alt = AltGr).
 *
 * The device turns characters into keystrokes with the layout the payload was
 * made for (Payload Studio's language / the layout chosen on the Flipper).
 * The target turns keystrokes back into characters with its own layout. When
 * the two differ, what appears on screen differs from the script.
 */
import { COMPOSE, LAYOUTS, ROWS } from "./data.js";

export const MOD = { CTRL: 0x01, SHIFT: 0x02, ALT: 0x04, GUI: 0x08, RALT: 0x40 };
const LAYERS = [
	["base", 0],
	["shift", MOD.SHIFT],
	["altgr", MOD.RALT],
	["shiftAltgr", MOD.RALT | MOD.SHIFT],
];
const FIXED = { " ": 0x2c, "\n": 0x28, "\t": 0x2b };
/** Windows sends the same scan code for HID 0x31 (US \) and 0x32 (ISO #). */
const sameKey = (usage) => (usage === 0x31 ? 0x32 : usage);

const cache = new Map();

/** Build lookup tables for a layout definition from data.js. */
export function buildLayout(def) {
	if (cache.has(def)) return cache.get(def);
	const keys = new Map(); // usage → { base, shift, altgr, shiftAltgr }
	const chars = new Map(); // char → { usage, mods, dead }
	const deadSet = new Set((def.dead || []).map(([layer, ch]) => `${layer}:${ch}`));
	for (const [layer, mods] of LAYERS) {
		const rows = def[layer];
		if (!rows) continue;
		rows.forEach((row, r) => {
			[...row].forEach((ch, i) => {
				if (ch === " ") return;
				const usage = ROWS[r][i];
				if (!keys.has(usage)) keys.set(usage, {});
				keys.get(usage)[layer] = ch;
				if (!chars.has(ch)) chars.set(ch, { usage, mods, dead: deadSet.has(`${layer}:${ch}`) });
			});
		});
	}
	for (const [usage, [base, shift]] of Object.entries(def.extra || {})) {
		keys.set(Number(usage), { base, shift });
		if (!chars.has(base)) chars.set(base, { usage: Number(usage), mods: 0, dead: false });
		if (!chars.has(shift)) chars.set(shift, { usage: Number(usage), mods: MOD.SHIFT, dead: false });
	}
	for (const [ch, usage] of Object.entries(FIXED)) chars.set(ch, { usage, mods: 0, dead: false });
	const layout = { id: def.id, name: def.name, keys, chars, deadSet };
	cache.set(def, layout);
	return layout;
}

export const layoutById = (id) => buildLayout(LAYOUTS.find((l) => l.id === id) || LAYOUTS[0]);

/**
 * A layout loaded from a Flipper .kl file: 128 little-endian uint16 values,
 * one per ASCII code, low byte = HID usage, high byte = modifiers. 0 = none.
 * It only says what the Flipper sends, so it can be the payload layout only.
 */
export function layoutFromKl(bytes, name = "custom .kl") {
	const view = bytes instanceof DataView ? bytes : new DataView(bytes.buffer ? bytes.buffer : bytes, bytes.byteOffset || 0);
	if (view.byteLength < 256) throw new Error("A .kl layout file is 256 bytes.");
	const chars = new Map();
	for (let code = 0; code < 128; code++) {
		const v = view.getUint16(code * 2, true);
		if (v & 0xff) chars.set(String.fromCharCode(code), { usage: v & 0xff, mods: v >> 8, dead: false });
	}
	for (const [ch, usage] of Object.entries(FIXED)) if (!chars.has(ch)) chars.set(ch, { usage, mods: 0, dead: false });
	return { id: "kl", name, keys: new Map(), chars, deadSet: new Set(), fromKl: true };
}

/** Raw .kl bytes as a plain array (for storing in settings) and back. */
export const klToArray = (buffer) => Array.from(new Uint8Array(buffer).slice(0, 256));
export const klFromArray = (arr, name) => layoutFromKl(new Uint8Array(arr), name);

/**
 * Keystrokes the device sends for one character.
 * style "ducky": a dead-key character is sent as dead key + space, and
 * accented letters missing from the layout are built from dead key + letter.
 * style "flipper": exactly what the layout table says, one keystroke.
 */
export function encodeChar(layout, ch, style) {
	const hit = layout.chars.get(ch);
	if (hit) {
		const stroke = { usage: hit.usage, mods: hit.mods };
		if (hit.dead && style === "ducky") return [stroke, { usage: 0x2c, mods: 0 }];
		return [stroke];
	}
	if (style !== "ducky") return null;
	for (const [accent, table] of Object.entries(COMPOSE)) {
		const base = Object.keys(table).find((b) => table[b] === ch);
		const dead = layout.chars.get(accent);
		const letter = base && layout.chars.get(base);
		if (dead?.dead && letter && !letter.dead) return [{ usage: dead.usage, mods: dead.mods }, { usage: letter.usage, mods: letter.mods }];
	}
	return null;
}

/** What the target shows for a keystroke. Holds the pending dead key. */
export class TargetKeyboard {
	constructor(layout) {
		this.layout = layout;
		this.pending = "";
	}

	/** Character(s) typed by a keystroke; "" for a dead key or a shortcut. */
	press({ usage, mods }, caps = false) {
		const ctrlAlt = (mods & (MOD.CTRL | MOD.ALT)) === (MOD.CTRL | MOD.ALT);
		const altgr = !!(mods & MOD.RALT) || ctrlAlt;
		if (!altgr && mods & (MOD.CTRL | MOD.ALT | MOD.GUI)) return ""; // a shortcut, not text
		const shift = !!(mods & (MOD.SHIFT | 0x20));
		let ch;
		if (usage === 0x2c) ch = " ";
		else if (usage === 0x28) ch = "\n";
		else if (usage === 0x2b) ch = "\t";
		else {
			const key = this.layout.keys.get(sameKey(usage));
			if (!key) return this.flush();
			const layer = altgr ? (shift ? "shiftAltgr" : "altgr") : shift ? "shift" : "base";
			ch = key[layer];
			if (!ch) return "";
			if (caps && !altgr && ch.toLowerCase() !== ch.toUpperCase()) ch = shift ? ch.toLowerCase() : ch.toUpperCase();
			if (this.layout.deadSet.has(`${layer}:${ch}`)) {
				const before = this.pending;
				this.pending = ch;
				return before; // a second dead key releases the first one as-is
			}
		}
		if (!this.pending) return ch;
		const accent = this.pending;
		this.pending = "";
		if (ch === " ") return accent;
		return COMPOSE[accent]?.[ch] || accent + ch;
	}

	/** A pending dead key typed as-is (e.g. before ENTER). */
	flush() {
		const out = this.pending;
		this.pending = "";
		return out;
	}

	/** The base character of a key, for showing shortcuts like CTRL+q. */
	keyLabel(usage) {
		return this.layout.keys.get(sameKey(usage))?.base;
	}
}

/** A .kl file matches a layout when every printable ASCII character sits on the same key. */
function sameKeys(a, b) {
	for (let c = 0x20; c < 0x7f; c++) {
		const ch = String.fromCharCode(c);
		const x = a.chars.get(ch);
		const y = b.chars.get(ch);
		if (!x !== !y) return false;
		// HID 0x31 and 0x32 are the same physical key position on PCs.
		const key = (u) => (u === 0x31 ? 0x32 : u);
		if (x && (key(x.usage) !== key(y.usage) || x.mods !== y.mods)) return false;
	}
	return true;
}

/**
 * The pair used by a dry run: what the device sends, what the target shows.
 */
export class Keyboard {
	constructor({ payload, target, style }) {
		this.payload = payload;
		this.target = new TargetKeyboard(target);
		this.style = style;
		this.same = payload.fromKl ? sameKeys(payload, target) : payload.id === target.id;
	}

	/** Type text. Returns what appears and the characters the payload layout can't send. */
	type(text, caps = false) {
		let shown = "";
		const missing = [];
		for (const ch of text) {
			const strokes = encodeChar(this.payload, ch, this.style);
			if (!strokes) {
				if (!missing.includes(ch)) missing.push(ch);
				continue;
			}
			for (const s of strokes) shown += this.target.press(s, caps);
		}
		return { shown, missing };
	}

	/**
	 * Key names for a shortcut as the target sees them: single characters are
	 * sent as the payload layout's key (without Shift) and shown as the
	 * target's character on that key, so CTRL a on a US payload reads CTRL q
	 * on a French PC.
	 */
	combo(keys) {
		return keys.map((k) => {
			if ([...k].length !== 1) return k;
			const hit = encodeChar(this.payload, k, "flipper")?.[0] || encodeChar(this.payload, k.toLowerCase(), "flipper")?.[0];
			if (!hit) return k;
			return this.target.keyLabel(hit.usage) || k;
		});
	}

	/** One character pressed on its own without Shift (Flipper key lines). */
	bareKey(ch) {
		const hit = encodeChar(this.payload, ch, "flipper")?.[0];
		if (!hit) return null;
		return this.target.press({ usage: hit.usage, mods: 0 });
	}

	flush() {
		return this.target.flush();
	}
}

export const LAYOUT_OPTIONS = LAYOUTS.map((l) => ({ id: l.id, name: l.name }));
