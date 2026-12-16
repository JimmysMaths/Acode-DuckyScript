/**
 * DuckyScript dry run: interprets the parser's syntax tree without any
 * hardware and reports what a USB Rubber Ducky would do.
 *
 *   const run = new DryRun(parse(source), options);
 *   for (let step = run.next(); !step.done; step = run.next()) { ... }
 *
 * `next()` returns { done, event }. Events (all carry `line` and `t`, the
 * simulated time in ms when they happen):
 *   type      { text }                  keystrokes that type text
 *   key       { keys: string[] }        a key or combo, e.g. ["GUI", "r"]
 *   hold      { keys } / release { keys }
 *   delay     { ms }
 *   led       { color: "red" | "green" | "off" }
 *   attackmode{ modes: string[] }
 *   wait      { what, message }         paused until resume() (e.g. button press)
 *   exfil     { name, value }
 *   log       { level: "info" | "warn" | "error", text }
 *   end       { reason: "done" | "stopped" | "limit" | "error", text }
 *
 * Simulated values are unsigned 16-bit, as on the device. Things the
 * simulator cannot know (host OS, lock keys, button presses) come from
 * `options` or from the UI through resume()/pressButton().
 */
import { parseExpression } from "../language/parser.js";
import { INTERNAL_VARS, has } from "../language/spec.js";

export const OS_VALUES = { WINDOWS: 1, MACOS: 2, LINUX: 3, CHROMEOS: 4, ANDROID: 5, IOS: 6 };
const OS_NAMES = Object.fromEntries(Object.entries(OS_VALUES).map(([k, v]) => [v, k]));
export const osName = (value) => OS_NAMES[value] || String(value);

const U16 = 0xffff;
const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const DIGITS = "0123456789";
const SPECIAL = "!@#$%^&*()-_=+[]{};:'\",.<>/?\\|`~";

/** HID usage IDs for INJECT_VAR / $_RANDOM_*_KEYCODE (US layout). */
const LOCK_KEYS = { CAPSLOCK: "caps", NUMLOCK: "num", SCROLLLOCK: "scroll" };

const KEYCODE_CHARS = (() => {
	const map = {};
	for (let i = 0; i < 26; i++) map[0x04 + i] = LETTERS[i];
	"1234567890".split("").forEach((c, i) => (map[0x1e + i] = c));
	Object.assign(map, { 0x2c: " ", 0x2d: "-", 0x2e: "=", 0x2f: "[", 0x30: "]", 0x31: "\\", 0x33: ";", 0x34: "'", 0x35: "`", 0x36: ",", 0x37: ".", 0x38: "/" });
	return map;
})();
const charToKeycode = (c) => Number(Object.keys(KEYCODE_CHARS).find((k) => KEYCODE_CHARS[k] === c.toLowerCase()) || 0);

export const DEFAULT_OPTIONS = {
	os: "WINDOWS", // what $_OS reports; OS-detection code cannot change it
	capsLock: false,
	numLock: true,
	scrollLock: false,
	seed: 1337,
	maxSteps: 1_000_000, // statements executed before giving up (runaway loops)
	maxRestarts: 3,
};

/** Small seeded PRNG (mulberry32) so a run can be repeated exactly. */
function rng(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

class Stop {
	constructor(reason, text) {
		this.reason = reason;
		this.text = text;
	}
}
class Restart {}
class Return {
	constructor(value) {
		this.value = value;
	}
}

export class DryRun {
	constructor(program, options = {}) {
		this.program = program;
		this.options = { ...DEFAULT_OPTIONS, ...options };
		this.restarts = 0;
		this.reset();
		this.gen = this.#main();
		this.finished = false;
	}

	reset() {
		const o = this.options;
		this.t = 0;
		this.steps = 0;
		this.vars = new Map();
		this.random = rng(o.seed + this.restarts);
		this.host = { caps: !!o.capsLock, num: !!o.numLock, scroll: !!o.scrollLock };
		this.saved = { ...this.host };
		this.internals = {
			$_OS: OS_VALUES[o.os] ?? OS_VALUES.WINDOWS,
			$_HOST_CONFIGURATION_REQUEST_COUNT: o.os === "WINDOWS" ? 3 : 1,
			$_RECEIVED_HOST_LOCK_LED_REPLY: 0,
			$_BUTTON_ENABLED: 1,
			$_BUTTON_USER_DEFINED: 0,
			$_BUTTON_PUSH_RECEIVED: 0,
			$_BUTTON_TIMEOUT: 1000,
			$_SYSTEM_LEDS_ENABLED: 1,
			$_STORAGE_LEDS_ENABLED: 1,
			$_INJECTING_LEDS_ENABLED: 1,
			$_EXFIL_LEDS_ENABLED: 0,
			$_EXFIL_MODE_ENABLED: 0,
			$_STORAGE_ACTIVITY_TIMEOUT: 0, // defaults from Hak5's official test suite
			$_STORAGE_ACTIVE: 0,
			$_JITTER_ENABLED: 0,
			$_JITTER_MAX: 20,
			$_RANDOM_MIN: 0,
			$_RANDOM_MAX: 9,
			$_RANDOM_SEED: o.seed & U16,
			$_PAYLOAD_PARSE_SPEED: 2,
			$_CURRENT_VID: 0x203a,
			$_CURRENT_PID: 0xfffe,
			$_CURRENT_ATTACKMODE: 1,
		};
		this.attackmode = ["HID"];
		this.savedAttackmode = null;
		this.defaultDelay = 0;
		this.held = new Set();
		this.injectMod = false;
		this.buttonHandler = null;
		this.pendingButton = false;
		this.warnedNoHid = false;
		this.warnedOs = false;
		this.functions = new Map();
		this.defines = this.program.symbols.defines;
		this.#collectFunctions(this.program.body);
	}

	/* ---------------- public API used by the UI ---------------- */

	/** Advance to the next event. */
	next() {
		if (this.finished) return { done: true };
		let step;
		try {
			step = this.gen.next(this.resumeValue);
		} catch (err) {
			this.finished = true;
			return { done: false, event: { kind: "end", reason: "error", text: `Simulator error: ${err.message}`, t: this.t, line: 0 } };
		}
		this.resumeValue = undefined;
		if (step.done) {
			this.finished = true;
			return { done: true };
		}
		if (step.value.kind === "end") this.finished = true;
		return { done: false, event: step.value };
	}

	/** Physical button press from the UI. Runs BUTTON_DEF at the next statement. */
	pressButton() {
		if (!this.internals.$_BUTTON_ENABLED) return false;
		this.internals.$_BUTTON_PUSH_RECEIVED = 1;
		this.pendingButton = true;
		return true;
	}

	get hostOs() {
		return osName(this.internals.$_OS);
	}

	/* ---------------- interpreter ---------------- */

	*#main() {
		for (;;) {
			try {
				yield* this.#block(this.program.body);
				yield this.#ev("end", 0, { reason: "done", text: "Payload finished." });
				return;
			} catch (signal) {
				if (signal instanceof Stop) {
					yield this.#ev("end", 0, { reason: signal.reason, text: signal.text });
					return;
				}
				if (signal instanceof Restart) {
					this.restarts++;
					if (this.restarts > this.options.maxRestarts) {
						yield this.#ev("end", 0, { reason: "limit", text: `RESTART_PAYLOAD ran ${this.restarts} times; stopping the dry run here.` });
						return;
					}
					const t = this.t;
					this.reset();
					this.t = t;
					yield this.#ev("log", 0, { level: "info", text: "RESTART_PAYLOAD: starting over." });
					continue;
				}
				if (signal instanceof Return) {
					yield this.#ev("log", 0, { level: "warn", text: "RETURN outside a function ends the payload." });
					yield this.#ev("end", 0, { reason: "done", text: "Payload finished." });
					return;
				}
				throw signal;
			}
		}
	}

	#ev(kind, line, data = {}) {
		return { kind, line, t: this.t, ...data };
	}

	#collectFunctions(body) {
		for (const s of body) {
			if (s.type === "function" && !this.functions.has(s.name)) this.functions.set(s.name, s);
			if (s.type === "extension") this.#collectFunctions(s.body || []);
		}
	}

	*#block(body) {
		let previous = null;
		for (const s of body) {
			if (this.pendingButton) yield* this.#runButtonHandler(s.line);
			this.#tick();
			if (s.type === "repeat") {
				const n = yield* this.#eval(s.expr, s.line);
				if (!previous) yield this.#ev("log", s.line, { level: "warn", text: "REPEAT has no previous command to repeat." });
				else for (let i = 0; i < n; i++) yield* this.#statement(previous);
				continue;
			}
			yield* this.#statement(s);
			if (!["function", "define", "var", "assign", "extension", "button"].includes(s.type)) previous = s;
		}
	}

	/** Count work done, so a runaway loop ends the dry run instead of freezing the app. */
	#tick() {
		if (++this.steps > this.options.maxSteps) {
			throw new Stop("limit", `Stopped after ${this.options.maxSteps.toLocaleString()} steps. Is there a loop that never ends?`);
		}
	}

	*#runButtonHandler(line) {
		this.pendingButton = false;
		if (this.buttonHandler) {
			yield this.#ev("log", line, { level: "info", text: "Button pressed: running BUTTON_DEF." });
			const handler = this.buttonHandler;
			yield* this.#block(handler.body || []);
		} else {
			// Hak5 docs: with no BUTTON_DEF the button stops the payload and enters arming mode.
			this.attackmode = ["STORAGE"];
			this.internals.$_CURRENT_ATTACKMODE = 2;
			yield this.#ev("attackmode", line, { modes: ["STORAGE"] });
			throw new Stop("stopped", "Button pressed with no BUTTON_DEF: the Ducky stops and becomes a flash drive (arming mode).");
		}
	}

	/** Statements that send keystrokes are followed by DEFAULT_DELAY. */
	*#afterAction(line) {
		if (this.defaultDelay > 0) yield* this.#delay(this.defaultDelay, line, true);
	}

	*#delay(ms, line, isDefault = false) {
		this.t += ms;
		yield { kind: "delay", line, t: this.t - ms, ms, isDefault };
	}

	*#checkHid(line) {
		if (!this.attackmode.includes("HID") && !this.warnedNoHid) {
			this.warnedNoHid = true;
			yield this.#ev("log", line, { level: "warn", text: `Keystrokes sent while ATTACKMODE is ${this.attackmode.join(" ") || "OFF"}: the target would not receive them.` });
		}
	}

	*#type(text, line) {
		if (!text) return;
		yield* this.#checkHid(line);
		if (this.internals.$_JITTER_ENABLED) {
			const jitter = Math.floor(this.random() * (this.internals.$_JITTER_MAX + 1)) * text.length;
			this.t += jitter;
		}
		const kb = this.options.keyboard;
		if (!kb) {
			yield this.#ev("type", line, { text });
			return;
		}
		// What the target shows depends on both keyboard layouts and Caps Lock.
		const { shown, missing } = kb.type(text, this.host.caps);
		if (missing.length) yield this.#ev("log", line, { level: "warn", text: `The ${kb.payload.name} layout has no key for ${missing.join(" ")}. It is left out of what gets typed.` });
		if (shown || text) yield this.#ev("type", line, { text: shown, sent: shown === text ? undefined : text });
	}

	*#keys(keys, line) {
		yield* this.#checkHid(line);
		const kb = this.options.keyboard;
		if (kb) {
			const pending = kb.flush(); // a dead key followed by a non-text key types as-is
			if (pending) yield this.#ev("type", line, { text: pending, sent: "" });
			const shown = kb.combo(keys);
			if (shown.some((k, i) => k !== keys[i])) {
				yield this.#ev("key", line, { keys: shown, sent: keys });
				for (const k of keys) if (LOCK_KEYS[k]) this.#toggleLock(LOCK_KEYS[k]);
				return;
			}
		}
		for (const k of keys) {
			if (k === "CAPSLOCK") this.#toggleLock("caps");
			if (k === "NUMLOCK") this.#toggleLock("num");
			if (k === "SCROLLLOCK") this.#toggleLock("scroll");
		}
		yield this.#ev("key", line, { keys });
	}

	/** $_CURRENT_ATTACKMODE is a bitmask: HID 1, STORAGE 2, SERIAL 4 (HID STORAGE = 3). */
	#syncAttackmode() {
		const bits = { HID: 1, STORAGE: 2, SERIAL: 4 };
		this.internals.$_CURRENT_ATTACKMODE = this.attackmode.reduce((n, m) => n | bits[m], 0);
		this.warnedNoHid = false;
	}

	#toggleLock(name) {
		if (!this.attackmode.includes("HID")) return;
		this.host[name] = !this.host[name];
		this.internals.$_RECEIVED_HOST_LOCK_LED_REPLY = 1;
	}

	/** Replace #DEFINEs (and whole-word bare DEFINE names) in typed text, like the compiler. */
	expandText(text) {
		if (!this.defines.size || !text) return text;
		const names = [...this.defines.keys()].sort((a, b) => b.length - a.length);
		let out = text;
		for (const name of names) {
			const value = this.defines.get(name).value ?? "";
			if (name.startsWith("#")) out = out.split(name).join(value);
			else out = out.replace(new RegExp(`(?<![A-Za-z0-9_$#])${name.replace(/[-]/g, "\\-")}(?![A-Za-z0-9_])`, "g"), value);
		}
		return out;
	}

	#expandWord(word) {
		return this.defines.has(word) ? this.defines.get(word).value : word;
	}

	*#statement(s) {
		const line = s.line;
		switch (s.type) {
			case "function":
			case "define":
				return;
			case "extension":
				yield* this.#block(s.body || []);
				return;
			case "button":
				this.buttonHandler = s;
				this.internals.$_BUTTON_USER_DEFINED = 1;
				yield this.#ev("log", line, { level: "info", text: "BUTTON_DEF set. Use the Button control to press it." });
				return;
			case "var":
			case "assign": {
				const value = s.expr ? yield* this.#eval(s.expr, line) : 0;
				yield* this.#setVar(s.name, value, line);
				return;
			}
			case "string": {
				// Hak5 docs: trailing spaces on a STRING line are not typed.
				const raw = s.block ? s.lines.map((l) => l.trim()) : [s.text.replace(/[ \t]+$/, "")];
				if (s.newline) {
					for (const l of raw) {
						yield* this.#type(this.expandText(l), line);
						yield* this.#keys(["ENTER"], line);
					}
				} else {
					yield* this.#type(this.expandText(raw.join("")), line);
				}
				yield* this.#afterAction(line);
				return;
			}
			case "keys": {
				const keys = s.keys.map((k) => this.#expandWord(k)).join(" ").split(/\s+/);
				if (this.injectMod) this.injectMod = false;
				yield* this.#keys(keys, line);
				yield* this.#afterAction(line);
				return;
			}
			case "hold":
			case "release": {
				const keys = s.keys.map((k) => this.#expandWord(k));
				if (s.type === "hold") keys.forEach((k) => this.held.add(k));
				else if (keys.length) keys.forEach((k) => this.held.delete(k));
				else this.held.clear();
				yield* this.#checkHid(line);
				yield this.#ev(s.type, line, { keys: keys.length ? keys : ["all keys"] });
				return;
			}
			case "delay": {
				// Hak5 docs: the shortest DELAY is 20 ms.
				const ms = Math.max(20, yield* this.#eval(s.expr, line));
				yield* this.#delay(ms, line);
				return;
			}
			case "default_delay":
				this.defaultDelay = yield* this.#eval(s.expr, line);
				yield this.#ev("log", line, { level: "info", text: `DEFAULT_DELAY ${this.defaultDelay} ms after every command.` });
				return;
			case "if": {
				for (const branch of s.branches) {
					if (!branch.cond) continue;
					if (yield* this.#eval(branch.cond, branch.line)) {
						yield* this.#block(branch.body);
						return;
					}
				}
				if (s.elseBody) yield* this.#block(s.elseBody);
				return;
			}
			case "while":
				if (!s.cond) return;
				while (yield* this.#eval(s.cond, line)) {
					this.#tick(); // an empty WHILE TRUE must not freeze the app
					yield* this.#block(s.body || []);
				}
				return;
			case "call":
				yield* this.#call(s.name, line);
				return;
			case "return":
				throw new Return(s.expr ? yield* this.#eval(s.expr, line) : 0);
			case "command":
				yield* this.#command(s);
				return;
			case "define-ref":
				yield this.#ev("log", line, { level: "warn", text: `Line expands DEFINE ${s.name}; the dry run skips it.` });
				return;
			case "unknown":
				yield this.#ev("log", line, { level: "error", text: `Skipped unknown command: ${s.text}` });
				return;
		}
	}

	*#command(s) {
		const { name, line } = s;
		const words = (s.args || "").split(/\s+/).filter(Boolean).map((w) => this.#expandWord(w));
		switch (name) {
			case "ATTACKMODE": {
				const modes = words.flatMap((w) => w.split(/\s+/)).filter(Boolean);
				this.attackmode = modes.filter((m) => ["HID", "STORAGE", "SERIAL"].includes(m));
				for (const m of modes) {
					const id = /^(VID|PID)_([0-9A-Fa-f]{4}|RANDOM)$/.exec(m);
					// The device reports these byte-swapped (USB little-endian); Hak5's test suite swaps them back.
					const value = id && (id[2] === "RANDOM" ? Math.floor(this.random() * 0x10000) : parseInt(id[2], 16));
					if (id) this.internals[`$_CURRENT_${id[1]}`] = ((value & 0xff) << 8) | (value >> 8);
				}
				this.#syncAttackmode();
				yield this.#ev("attackmode", line, { modes });
				return;
			}
			case "SAVE_ATTACKMODE":
				this.savedAttackmode = { modes: [...this.attackmode], vid: this.internals.$_CURRENT_VID, pid: this.internals.$_CURRENT_PID };
				return;
			case "RESTORE_ATTACKMODE":
				if (this.savedAttackmode) {
					this.attackmode = [...this.savedAttackmode.modes];
					this.internals.$_CURRENT_VID = this.savedAttackmode.vid;
					this.internals.$_CURRENT_PID = this.savedAttackmode.pid;
					this.#syncAttackmode();
				}
				yield this.#ev("attackmode", line, { modes: this.attackmode.length ? this.attackmode : ["OFF"] });
				return;
			case "LED_R":
				yield this.#ev("led", line, { color: "red" });
				return;
			case "LED_G":
				yield this.#ev("led", line, { color: "green" });
				return;
			case "LED_OFF":
				yield this.#ev("led", line, { color: "off" });
				return;
			case "STOP_PAYLOAD":
				throw new Stop("stopped", "STOP_PAYLOAD: payload stopped.");
			case "RESTART_PAYLOAD":
				throw new Restart();
			case "HIDE_PAYLOAD":
			case "RESTORE_PAYLOAD":
				yield this.#ev("log", line, { level: "info", text: name === "HIDE_PAYLOAD" ? "Payload files hidden from storage." : "Payload files visible again." });
				return;
			case "SAVE_HOST_KEYBOARD_LOCK_STATE":
				this.saved = { ...this.host };
				return;
			case "RESTORE_HOST_KEYBOARD_LOCK_STATE": {
				const keys = [];
				if (this.host.caps !== this.saved.caps) keys.push("CAPSLOCK");
				if (this.host.num !== this.saved.num) keys.push("NUMLOCK");
				if (this.host.scroll !== this.saved.scroll) keys.push("SCROLLLOCK");
				for (const k of keys) yield* this.#keys([k], line);
				return;
			}
			case "ENABLE_BUTTON":
			case "DISABLE_BUTTON":
				this.internals.$_BUTTON_ENABLED = name === "ENABLE_BUTTON" ? 1 : 0;
				return;
			case "INJECT_MOD":
				this.injectMod = true;
				return;
			case "INJECT_VAR": {
				const code = s.expr ? yield* this.#eval(s.expr, line) : 0;
				const ch = KEYCODE_CHARS[code];
				if (ch !== undefined) yield* this.#type(ch, line);
				else yield* this.#keys([`keycode 0x${code.toString(16).padStart(2, "0")}`], line);
				yield* this.#afterAction(line);
				return;
			}
			case "EXFIL": {
				const value = s.expr ? yield* this.#eval(s.expr, line) : 0;
				yield this.#ev("exfil", line, { name: s.args, value });
				return;
			}
			case "RANDOM_LOWERCASE_LETTER":
			case "RANDOM_UPPERCASE_LETTER":
			case "RANDOM_LETTER":
			case "RANDOM_NUMBER":
			case "RANDOM_SPECIAL":
			case "RANDOM_CHAR": {
				const sets = {
					RANDOM_LOWERCASE_LETTER: LETTERS,
					RANDOM_UPPERCASE_LETTER: LETTERS.toUpperCase(),
					RANDOM_LETTER: LETTERS + LETTERS.toUpperCase(),
					RANDOM_NUMBER: DIGITS,
					RANDOM_SPECIAL: SPECIAL,
					RANDOM_CHAR: LETTERS + LETTERS.toUpperCase() + DIGITS + SPECIAL,
				};
				const set = sets[name];
				yield* this.#type(set[Math.floor(this.random() * set.length)], line);
				yield* this.#afterAction(line);
				return;
			}
			case "WAIT_FOR_BUTTON_PRESS":
				if (!this.internals.$_BUTTON_ENABLED) {
					yield this.#ev("log", line, { level: "warn", text: "WAIT_FOR_BUTTON_PRESS while the button is disabled would wait forever." });
				}
				yield* this.#wait("button", "Waiting for the button to be pressed.", line);
				return;
			case "WAIT_FOR_CAPS_ON":
			case "WAIT_FOR_CAPS_OFF":
			case "WAIT_FOR_CAPS_CHANGE":
			case "WAIT_FOR_NUM_ON":
			case "WAIT_FOR_NUM_OFF":
			case "WAIT_FOR_NUM_CHANGE":
			case "WAIT_FOR_SCROLL_ON":
			case "WAIT_FOR_SCROLL_OFF":
			case "WAIT_FOR_SCROLL_CHANGE": {
				const [, lock, want] = /^WAIT_FOR_(CAPS|NUM|SCROLL)_(ON|OFF|CHANGE)$/.exec(name);
				const key = lock.toLowerCase();
				const label = { caps: "Caps Lock", num: "Num Lock", scroll: "Scroll Lock" }[key];
				if (want === "ON" && this.host[key]) return;
				if (want === "OFF" && !this.host[key]) return;
				yield* this.#wait(`${key}-${want.toLowerCase()}`, `Waiting for the target to ${want === "CHANGE" ? "toggle" : `turn ${want.toLowerCase()}`} ${label}.`, line);
				this.host[key] = want === "CHANGE" ? !this.host[key] : want === "ON";
				return;
			}
			case "WAIT_FOR_STORAGE_ACTIVITY":
			case "WAIT_FOR_STORAGE_INACTIVITY":
				yield* this.#wait(name === "WAIT_FOR_STORAGE_ACTIVITY" ? "storage-activity" : "storage-inactivity", name === "WAIT_FOR_STORAGE_ACTIVITY" ? "Waiting for the target to read or write the Ducky's storage." : "Waiting for storage activity to stop.", line);
				return;
			case "RESET":
				this.held.clear();
				yield this.#ev("release", line, { keys: ["all keys"] });
				yield this.#ev("log", line, { level: "info", text: "RESET: all held keys released." });
				return;
			case "KEY_DOWN":
			case "KEY_UP":
			case "MOD_DOWN":
			case "MOD_UP":
			case "MOD_KEY_DOWN":
			case "MOD_KEY_UP":
			case "INJECT":
				yield this.#ev("log", line, { level: "info", text: `${name} ${s.args || ""}: raw HID report (not shown on the screen).`.replace(" :", ":") });
				return;
			default:
				yield this.#ev("log", line, { level: "info", text: `${name} ${s.args || ""}`.trim() });
		}
	}

	*#wait(what, message, line) {
		yield this.#ev("wait", line, { what, message });
		if (what === "button") this.internals.$_BUTTON_PUSH_RECEIVED = 1;
	}

	*#call(name, line) {
		const fn = this.functions.get(name);
		if (!fn) {
			yield this.#ev("log", line, { level: "error", text: `Unknown function ${name}().` });
			return 0;
		}
		try {
			yield* this.#block(fn.body || []);
		} catch (signal) {
			if (signal instanceof Return) return signal.value & U16;
			throw signal;
		}
		return 0;
	}

	*#setVar(name, value, line) {
		value &= U16;
		if (name.startsWith("$_")) {
			if (name === "$_OS") {
				if (value !== this.internals.$_OS && !this.warnedOs) {
					this.warnedOs = true;
					yield this.#ev("log", line, { level: "info", text: `OS detection chose ${osName(value)}; the dry run keeps the host OS from Settings (${this.hostOs}).` });
				}
				return;
			}
			if (name === "$_RANDOM_MIN" || name === "$_RANDOM_MAX" || has(INTERNAL_VARS, name)) this.internals[name] = value;
			return;
		}
		this.vars.set(name, value);
	}

	#readVar(name) {
		if (name === "$_RANDOM_INT") {
			const lo = Math.min(this.internals.$_RANDOM_MIN, this.internals.$_RANDOM_MAX);
			const hi = Math.max(this.internals.$_RANDOM_MIN, this.internals.$_RANDOM_MAX);
			return lo + Math.floor(this.random() * (hi - lo + 1));
		}
		const randomKey = /^\$_RANDOM_(LOWER_LETTER|UPPER_LETTER|LETTER|NUMBER|SPECIAL|CHAR)_KEYCODE$/.exec(name);
		if (randomKey) {
			const pool = randomKey[1] === "NUMBER" ? DIGITS : LETTERS;
			return charToKeycode(pool[Math.floor(this.random() * pool.length)]);
		}
		if (name === "$_CAPSLOCK_ON") return this.host.caps ? 1 : 0;
		if (name === "$_NUMLOCK_ON") return this.host.num ? 1 : 0;
		if (name === "$_SCROLLLOCK_ON") return this.host.scroll ? 1 : 0;
		if (name === "$_SAVED_CAPSLOCK_ON") return this.saved.caps ? 1 : 0;
		if (name === "$_SAVED_NUMLOCK_ON") return this.saved.num ? 1 : 0;
		if (name === "$_SAVED_SCROLLLOCK_ON") return this.saved.scroll ? 1 : 0;
		if (name.startsWith("$_")) return this.internals[name] ?? 0;
		return this.vars.get(name);
	}

	/** Evaluate an expression node. A generator because it may call functions. */
	*#eval(node, line) {
		if (!node) return 0;
		switch (node.type) {
			case "num":
				return node.value & U16;
			case "bool":
				return node.value ? 1 : 0;
			case "const":
				return node.name === "TRUE" ? 1 : node.name === "FALSE" ? 0 : OS_VALUES[node.name] ?? 0;
			case "var": {
				const v = this.#readVar(node.name);
				if (v === undefined) {
					yield this.#ev("log", line, { level: "error", text: `${node.name} has no value (missing VAR); using 0.` });
					return 0;
				}
				return v;
			}
			case "define":
			case "ident": {
				const def = this.defines.get(node.name);
				if (!def) {
					yield this.#ev("log", line, { level: "error", text: `${node.name} is not defined; using 0.` });
					return 0;
				}
				const parsed = (def.parsed ||= parseExpression(def.value || "0"));
				if (!parsed.expr) {
					yield this.#ev("log", line, { level: "error", text: `DEFINE ${node.name} (${def.value}) is not a number or expression; using 0.` });
					return 0;
				}
				return yield* this.#eval(parsed.expr, line);
			}
			case "call":
				return yield* this.#call(node.name, line);
			case "unary": {
				const v = yield* this.#eval(node.arg, line);
				return node.op === "!" ? (v ? 0 : 1) : -v & U16;
			}
			case "binary": {
				const { op } = node;
				const a = yield* this.#eval(node.left, line);
				if (op === "&&" && !a) return 0;
				if (op === "||" && a) return 1;
				const b = yield* this.#eval(node.right, line);
				switch (op) {
					case "&&":
					case "||":
						return b ? 1 : 0;
					case "+":
						return (a + b) & U16;
					case "-":
						return (a - b) & U16;
					case "*":
						return Math.imul(a, b) & U16;
					case "/":
					case "%":
						if (b === 0) {
							yield this.#ev("log", line, { level: "error", text: "Division by zero; using 0." });
							return 0;
						}
						return op === "/" ? Math.floor(a / b) : a % b;
					case "^": {
						let r = 1;
						for (let i = 0; i < b && i < 32; i++) r = Math.imul(r, a) & U16;
						return r;
					}
					case "&":
						return a & b;
					case "|":
						return a | b;
					case "<<":
						return (a << b) & U16;
					case ">>":
						return a >>> b;
					case "==":
						return a === b ? 1 : 0;
					case "!=":
						return a !== b ? 1 : 0;
					case "<":
						return a < b ? 1 : 0;
					case ">":
						return a > b ? 1 : 0;
					case "<=":
						return a <= b ? 1 : 0;
					case ">=":
						return a >= b ? 1 : 0;
				}
				return 0;
			}
		}
		return 0;
	}
}

/** Human-readable one-liner for an event (used by the log and tests). */
export function describe(event) {
	switch (event.kind) {
		case "type":
			if (event.sent === "") return `Dead key types "${event.text}"`;
			return event.sent !== undefined ? `Type "${event.sent}" → appears as "${event.text}"` : `Type "${event.text}"`;
		case "key":
			return event.sent ? `Press ${event.sent.join(" + ")} → the target reads ${event.keys.join(" + ")}` : `Press ${event.keys.join(" + ")}`;
		case "hold":
			return `Hold ${event.keys.join(" + ")}`;
		case "release":
			return `Release ${event.keys.join(" + ")}`;
		case "delay":
			return event.isDefault ? `Wait ${event.ms} ms (DEFAULT_DELAY)` : `Wait ${event.ms} ms`;
		case "led":
			return event.color === "off" ? "LED off" : `LED ${event.color}`;
		case "attackmode":
			return `ATTACKMODE ${event.modes.join(" ")}`;
		case "wait":
			return event.message;
		case "exfil":
			return `EXFIL ${event.name} = ${event.value}`;
		case "log":
			return event.text;
		case "end":
			return event.text;
	}
	return event.kind;
}

