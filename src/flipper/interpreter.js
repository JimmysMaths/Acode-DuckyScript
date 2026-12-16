/**
 * Dry run for Flipper Zero BadUSB scripts (Momentum firmware).
 *
 * Mirrors the firmware worker (ducky_script.c):
 *   - each non-empty line runs, then waits its own delay + DEFAULT_DELAY
 *     (REM, ID and REPEAT lines get DEFAULT_DELAY too; empty lines don't)
 *   - STRING_DELAY applies to the next STRING only; DEFAULT_STRING_DELAY to all
 *   - REPEAT n runs the line before it n more times
 *   - WAIT_FOR_BUTTON_PRESS continues with no delay after OK is pressed
 *   - DELAY 0, unknown MEDIA keys, holding a 6th key or RELEASE with nothing
 *     held stop the script with an error
 *   - pressing OK while the script runs stops it
 *
 * Emits the same events as the USB Rubber Ducky dry run, so the same view
 * can show them: type, key, hold, release, delay, wait, log, end.
 */
import { MAX_HELD, isTypable } from "./spec.js";

export const DEFAULT_OPTIONS = {
	capsLock: false,
	numLock: true,
	scrollLock: false,
	maxSteps: 1_000_000,
};

class Stop {
	constructor(reason, text) {
		this.reason = reason;
		this.text = text;
	}
}

const LOCKS = { CAPSLOCK: "caps", NUMLOCK: "num", SCROLLLOCK: "scroll" };

export class FlipperRun {
	constructor(program, options = {}) {
		this.program = program;
		this.options = { ...DEFAULT_OPTIONS, ...options };
		const o = this.options;
		this.t = 0;
		this.steps = 0;
		this.host = { caps: !!o.capsLock, num: !!o.numLock, scroll: !!o.scrollLock };
		this.held = 0;
		this.defdelay = 0;
		this.stringdelay = 0;
		this.defstringdelay = 0;
		this.stopRequested = false;
		this.finished = false;
		this.gen = this.#main();
	}

	next() {
		if (this.finished) return { done: true };
		const step = this.gen.next();
		if (step.done) {
			this.finished = true;
			return { done: true };
		}
		if (step.value.kind === "end") this.finished = true;
		return { done: false, event: step.value };
	}

	/** OK pressed while the script runs: the Flipper stops it. */
	pressButton() {
		this.stopRequested = true;
		return true;
	}

	#ev(kind, line, data = {}) {
		return { kind, line, t: this.t, ...data };
	}

	*#delay(ms, line, isDefault = false) {
		if (ms <= 0) return;
		this.t += ms;
		yield { kind: "delay", line, t: this.t - ms, ms, isDefault };
	}

	*#main() {
		try {
			const id = this.program.body.find((s) => s.type === "id" && s.active);
			if (id) yield this.#ev("log", id.line, { level: "info", text: `${id.kind === "ID" ? "USB" : "Bluetooth"} device ID: ${id.value}` });
			let previous = null;
			for (const st of this.program.body) {
				yield* this.#run(st);
				if (st.type === "repeat") {
					if (!previous) {
						yield this.#ev("log", st.line, { level: "warn", text: "REPEAT has no line before it to repeat." });
					} else if (previous.type === "repeat") {
						yield this.#ev("log", st.line, { level: "warn", text: "REPEAT after REPEAT isn't simulated: use one REPEAT with the total count." });
					} else {
						for (let i = 0; i < st.count; i++) yield* this.#run(previous, st.line);
					}
				}
				previous = st;
			}
			yield this.#ev("end", 0, { reason: "done", text: "Script finished." });
		} catch (signal) {
			if (!(signal instanceof Stop)) throw signal;
			yield this.#ev("end", this.errorLine || 0, { reason: signal.reason, text: signal.text });
		}
	}

	#fail(line, text) {
		this.errorLine = line;
		return new Stop("error", `Script error on line ${line}: ${text}`);
	}

	/** Run one line, then wait its delay plus DEFAULT_DELAY. `repeatLine` marks a REPEAT run. */
	*#run(st, repeatLine) {
		if (this.stopRequested) throw new Stop("stopped", "Stopped: OK was pressed while the script was running.");
		if (++this.steps > this.options.maxSteps) throw new Stop("limit", `Stopped after ${this.options.maxSteps.toLocaleString()} steps.`);
		const line = st.line;
		let wait = 0;
		switch (st.type) {
			case "rem":
			case "id":
			case "repeat":
				break;
			case "error":
				throw this.#fail(line, st.message);
			case "delay":
				wait = st.ms;
				break;
			case "default_delay":
				this.defdelay = st.ms;
				yield this.#ev("log", line, { level: "info", text: `DEFAULT_DELAY: ${st.ms} ms after every line.` });
				break;
			case "string_delay":
				this.stringdelay = st.ms;
				break;
			case "default_string_delay":
				this.defstringdelay = st.ms;
				yield this.#ev("log", line, { level: "info", text: `DEFAULT_STRING_DELAY: ${st.ms} ms between keystrokes.` });
				break;
			case "string": {
				const text = st.text + (st.newline ? "\n" : "");
				const per = this.stringdelay || this.defstringdelay;
				this.stringdelay = 0;
				yield* this.#typeText(text, line);
				if (per) {
					const ms = per * text.length;
					this.t += ms;
					yield { kind: "delay", line, t: this.t - ms, ms, isDefault: false, note: "string" };
				}
				break;
			}
			case "altchar":
				yield* this.#numlockOn(line);
				yield this.#ev("key", line, { keys: ["ALT", `numpad ${st.code}${st.code >= 32 && st.code < 127 ? ` (${String.fromCharCode(st.code)})` : ""}`] });
				break;
			case "altstring":
				yield* this.#numlockOn(line);
				yield this.#ev("log", line, { level: "info", text: "ALTSTRING: each character is typed as ALT + numpad code, so the keyboard layout doesn't matter." });
				yield* this.#typeText(st.text, line, false);
				break;
			case "sysrq":
				yield this.#ev("key", line, { keys: ["ALT", "PRINTSCREEN", st.key || st.char] });
				break;
			case "hold":
				if (this.held >= MAX_HELD) throw this.#fail(line, "Too many keys are held (the limit is 5).");
				this.held++;
				yield this.#ev("hold", line, { keys: [st.key || st.mouse || st.char] });
				break;
			case "release":
				if (this.held === 0) throw this.#fail(line, "No keys are held.");
				this.held--;
				yield this.#ev("release", line, { keys: [st.key || st.mouse || st.char] });
				break;
			case "wait_button":
				yield this.#ev("wait", line, { what: "button", message: "Waiting for OK to be pressed on the Flipper." });
				return; // the firmware continues with no delay
			case "media":
				yield this.#ev("key", line, { keys: [`MEDIA ${st.key}`] });
				break;
			case "globe":
				yield this.#ev("key", line, { keys: ["GLOBE", st.key || st.char] });
				break;
			case "mouse_move":
				yield this.#ev("log", line, { level: "info", text: `Mouse moves ${st.x}, ${st.y}.` });
				break;
			case "mouse_scroll":
				yield this.#ev("log", line, { level: "info", text: `Mouse scrolls ${st.delta}.` });
				break;
			case "click":
				yield this.#ev("log", line, { level: "info", text: `Mouse: ${st.button.replace("_", "").replace("CLICK", " click").toLowerCase()}.` });
				break;
			case "keys": {
				const main = st.key || st.char;
				const kb = this.options.keyboard;
				if (kb) yield* this.#flushDead(line);
				if (!st.mods.length && st.char) {
					// The firmware sends the layout's key for this character without its Shift.
					const shown = kb ? kb.bareKey(st.rawChar || st.char) : st.char;
					if (shown === null) yield this.#ev("log", line, { level: "warn", text: `The ${kb.payload.name} layout has no key for ${st.rawChar}: nothing is pressed.` });
					else if (shown) yield this.#ev("type", line, { text: shown, sent: kb && shown !== st.char ? st.char : undefined });
				} else {
					const keys = main ? [...st.mods, main] : st.mods;
					const shown = kb ? kb.combo(keys) : keys;
					if (keys.length) yield this.#ev("key", line, shown.some((k, i) => k !== keys[i]) ? { keys: shown, sent: keys } : { keys });
				}
				if (!st.mods.length && LOCKS[st.key]) this.host[LOCKS[st.key]] = !this.host[LOCKS[st.key]];
				break;
			}
		}
		if (repeatLine && st.type !== "rem") yield this.#ev("log", repeatLine, { level: "info", text: `REPEAT: line ${st.line} again.` });
		yield* this.#delay(wait, line);
		yield* this.#delay(this.defdelay, line, true);
	}

	*#numlockOn(line) {
		if (this.host.num) return;
		this.host.num = true;
		yield this.#ev("key", line, { keys: ["NUMLOCK"] });
	}

	*#flushDead(line) {
		const pending = this.options.keyboard?.flush();
		if (pending) yield this.#ev("type", line, { text: pending, sent: "" });
	}

	/** Type text; ENTER for newlines, characters the layout lacks are skipped. */
	*#typeText(text, line, useLayout = true) {
		const kb = useLayout ? this.options.keyboard : null;
		const out = (chunk) => {
			if (!kb) return this.#ev("type", line, { text: chunk });
			const { shown, missing } = kb.type(chunk, this.host.caps);
			if (missing.length) this.pendingLog = `The ${kb.payload.name} layout has no key for ${missing.join(" ")}: the Flipper skips ${missing.length > 1 ? "them" : "it"}.`;
			return this.#ev("type", line, { text: shown, sent: shown === chunk ? undefined : chunk });
		};
		let chunk = "";
		for (const ch of text) {
			if (ch === "\n") {
				if (chunk) yield out(chunk);
				chunk = "";
				if (kb) yield* this.#flushDead(line);
				yield this.#ev("key", line, { keys: ["ENTER"] });
			} else if (isTypable(ch)) chunk += ch;
		}
		if (chunk) yield out(chunk);
		if (this.pendingLog) {
			yield this.#ev("log", line, { level: "warn", text: this.pendingLog });
			this.pendingLog = null;
		}
	}
}
