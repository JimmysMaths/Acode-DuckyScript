/**
 * Flipper Zero BadUSB (Momentum) parser and checker.
 *
 * It reads each line the way the firmware does (ducky_script.c):
 *   - the line is trimmed, and empty lines are skipped
 *   - the command is everything up to the first space, matched case-sensitively
 *   - anything that isn't a command is a key line: a chain of modifiers
 *     (joined by spaces or "-"), then a key name, or else the FIRST CHARACTER
 *     of what is left. So an unknown word is not an error on the device: it
 *     just presses one key. The checker reports those, because they are
 *     almost always mistakes (often DuckyScript 3.0 code).
 *
 * parseFlipper(text) → { body, diagnostics }
 * Each statement has `type`, `line` (1-based), plus fields per type.
 */
import { COMMANDS as DUCKY3_COMMANDS } from "../language/spec.js";
import { COMMANDS, KEYS, MEDIA_KEYS, MODIFIERS, MOUSE_BUTTONS, baseKeyOf, has, isTypable } from "./spec.js";

const MODIFIER_ORDER = Object.keys(MODIFIERS);

/** Mac modifier names from DuckyScript 3.0 that the Flipper doesn't know. */
const FOREIGN_MODIFIER = /^(COMMAND|OPTION)(?=$|-)/;

/** Parse a key line like the firmware's ducky_parse_line. */
export function parseKeyLine(text) {
	let rest = text;
	const mods = [];
	for (;;) {
		const mod = MODIFIER_ORDER.find((m) => rest.startsWith(m) && (rest.length === m.length || rest[m.length] === " " || rest[m.length] === "-"));
		if (!mod) break;
		mods.push(mod === "CONTROL" ? "CTRL" : mod === "WINDOWS" ? "GUI" : mod);
		rest = rest.slice(mod.length);
		if (rest[0] === " " || rest[0] === "-") rest = rest.slice(1);
	}
	const word = /^\S*/.exec(rest)[0];
	if (word && has(KEYS, word)) return { mods, key: word, rest };
	if (rest) return { mods, char: rest[0], rest };
	return { mods, rest };
}

/** Key name or one character, as ducky_get_keycode reads it. */
function keyArg(arg, { modifiers = false, mouse = false } = {}) {
	const word = /^\S*/.exec(arg)[0];
	if (mouse && has(MOUSE_BUTTONS, word)) return { mouse: word };
	if (has(KEYS, word)) return { key: word };
	if (modifiers && has(MODIFIERS, word)) return { key: word === "CONTROL" ? "CTRL" : word === "WINDOWS" ? "GUI" : word };
	if (arg) return { char: arg[0], extra: arg.length > 1 };
	return {};
}

const showChar = (c) => (c === " " ? "space" : `'${c}'`);

export function parseFlipper(source) {
	const text = source.replace(/\r\n?/g, "\n");
	const diagnostics = [];
	const body = [];
	const report = (from, to, severity, message) => diagnostics.push({ from, to: Math.max(to, from + 1), severity, message });

	let offset = 0;
	let firstNonEmpty = true;
	let held = 0;
	let previous = null;

	const rawLines = text.split("\n");
	for (let index = 0; index < rawLines.length; index++) {
		const content = rawLines[index];
		const from = offset;
		const to = offset + content.length;
		offset = to + 1;

		const trimmed = content.trim();
		if (!trimmed) continue;
		const lineNo = index + 1;
		const start = from + (content.length - content.trimStart().length);
		const end = start + trimmed.length;
		const isFirstLine = index === 0;
		const wasFirst = firstNonEmpty;
		firstNonEmpty = false;

		const space = trimmed.indexOf(" ");
		const word = space < 0 ? trimmed : trimmed.slice(0, space);
		// With no space the firmware reads the "argument" from the 2nd character
		// of the line, so a bare "STRING" types "TRING". Text commands handle that below.
		const arg = space < 0 ? "" : trimmed.slice(space + 1);
		const argFrom = space < 0 ? end : start + space + 1;
		const push = (type, fields = {}) => {
			const st = { type, line: lineNo, ...fields };
			body.push(st);
			return st;
		};

		if (/\t/.test(word)) {
			report(start, end, "error", "Use a space, not a tab, after the command. The Flipper splits commands at the first space only.");
		}

		if (has(COMMANDS, word)) {
			const spec = COMMANDS[word];
			const name = spec.alias || word;
			const needsArg = spec.args !== "none" && spec.args !== "text";
			if (space < 0 && needsArg) {
				report(start, end, "error", `${word} needs a value.`);
				push("error", { message: `${word} needs a value.` });
				previous = body[body.length - 1];
				continue;
			}
			if (space < 0 && spec.args === "text" && word !== "REM") {
				report(start, end, "error", `${word} with nothing after it types "${trimmed.slice(1)}" on the Flipper. Flipper has no STRING blocks: put the text on the same line.`);
			}
			let st;
			switch (spec.args) {
				case "text":
					if (name === "REM") st = push("rem");
					else {
						const typed = space < 0 ? trimmed.slice(1) : arg;
						const bad = [...typed].filter((c) => !isTypable(c));
						if (bad.length) report(argFrom, end, "warning", `The Flipper skips characters it can't type: ${[...new Set(bad)].join(" ")}`);
						if (/[ \t]+$/.test(content)) report(end, to, "warning", `Trailing spaces after ${word} are not typed: the Flipper trims every line. Add a SPACE line instead.`);
						if (name === "ALTSTRING") st = push("altstring", { text: typed });
						else st = push("string", { text: typed, newline: name === "STRINGLN" });
					}
					break;
				case "uint": {
					// The firmware reads the leading digits and ignores whatever follows.
					const num = /^\s*\d+/.exec(arg);
					const extra = num ? arg.slice(num[0].length).trim() : "";
					if (num && extra) {
						report(argFrom + num[0].length, end, name === "REPEAT" ? "error" : "warning",
							name === "REPEAT"
								? `REPEAT repeats the previous line; "${extra}" is ignored. Put ${extra} on its own line first, then REPEAT ${Math.max(1, Number(num[0]) - 1)}.`
								: `The Flipper reads ${num[0].trim()} and ignores "${extra}".`);
					}
					if (!num) {
						const msg = /^\$|\(/.test(arg)
							? `${word} on the Flipper takes a plain number. Variables and expressions are DuckyScript 3.0 (USB Rubber Ducky) only.`
							: `${word} needs a whole number, e.g. ${word} 500.`;
						report(argFrom, end, "error", msg);
						st = push("error", { message: msg });
						break;
					}
					const n = Number(num[0]);
					if (name === "DELAY" && n === 0) {
						report(argFrom, end, "error", "DELAY 0 stops the script with an error on the Flipper. Use 1 or more, or delete the line.");
						st = push("error", { message: "DELAY 0 is an error on the Flipper." });
						break;
					}
					if (name === "REPEAT" && n === 0) {
						report(argFrom, end, "error", "REPEAT 0 stops the script with an error on the Flipper.");
						st = push("error", { message: "REPEAT 0 is an error on the Flipper." });
						break;
					}
					if (name === "REPEAT" && !previous) report(start, end, "warning", "REPEAT repeats the previous line, but there is none.");
					if (name === "REPEAT" && previous?.type === "repeat") report(start, end, "warning", "REPEAT after REPEAT repeats the REPEAT line itself. Use one REPEAT with the total count.");
					st = push(name.toLowerCase(), { ms: n, count: n });
					break;
				}
				case "digits":
					// The firmware reads the leading digits and ignores whatever follows.
					const num = /^\s*\d+/.exec(arg);
					const extra = num ? arg.slice(num[0].length).trim() : "";
					if (num && extra) {
						report(argFrom + num[0].length, end, name === "REPEAT" ? "error" : "warning",
							name === "REPEAT"
								? `REPEAT repeats the previous line; "${extra}" is ignored. Put ${extra} on its own line first, then REPEAT ${Math.max(1, Number(num[0]) - 1)}.`
								: `The Flipper reads ${num[0].trim()} and ignores "${extra}".`);
					}
					if (!num) {
						report(argFrom, end, "error", "ALTCHAR needs a decimal character code, e.g. ALTCHAR 64 for @.");
						st = push("error", { message: "ALTCHAR needs a decimal code." });
					} else st = push("altchar", { code: Number(arg) });
					break;
				case "key":
				case "char": {
					const k = keyArg(arg, { modifiers: spec.args === "key", mouse: spec.args === "key" });
					if (k.extra) report(argFrom, end, "error", `Unknown key ${/^\S*/.exec(arg)[0]}. The Flipper would use only its first character, ${showChar(baseKeyOf(k.char))}.`);
					else if (k.char && !isTypable(k.char)) report(argFrom, end, "error", `The Flipper has no key for ${k.char}.`);
					if (name === "HOLD") {
						held++;
						if (held > 5) report(start, end, "error", "The Flipper can hold at most 5 keys at once.");
					}
					if (name === "RELEASE") {
						if (held === 0) report(start, end, "error", "RELEASE with no key held stops the script with an error on the Flipper.");
						held = Math.max(0, held - 1);
					}
					st = push(name.toLowerCase(), { ...k, char: k.char && baseKeyOf(k.char) });
					break;
				}
				case "media":
					if (!has(MEDIA_KEYS, arg)) {
						report(argFrom, end, "error", `Unknown media key ${arg}. Try VOLUME_UP, VOLUME_DOWN, MUTE, PLAY_PAUSE or NEXT_TRACK.`);
						st = push("error", { message: `Unknown media key ${arg}.` });
					} else st = push("media", { key: arg });
					break;
				case "xy": {
					const m = /^(-?\d+) (-?\d+)$/.exec(arg);
					if (!m) {
						report(argFrom, end, "error", `${word} needs two numbers: x y (e.g. ${word} 100 -50).`);
						st = push("error", { message: `${word} needs x y.` });
					} else st = push("mouse_move", { x: Number(m[1]), y: Number(m[2]) });
					break;
				}
				case "int":
					if (!/^-?\d+$/.test(arg)) {
						report(argFrom, end, "error", `${word} needs a number (negative scrolls up).`);
						st = push("error", { message: `${word} needs a number.` });
					} else st = push("mouse_scroll", { delta: Number(arg) });
					break;
				case "id":
				case "bleid": {
					if (!isFirstLine) {
						report(start, end, "warning", wasFirst ? `${word} must be on the very first line of the file (no empty lines above it).` : `${word} only works on the first line. Here the Flipper ignores it.`);
					} else if (spec.args === "id" && !/^[0-9A-Fa-f]{1,4}:[0-9A-Fa-f]{1,4}( [^:]{1,31}:.{1,31})?$/.test(arg)) {
						report(argFrom, end, "error", "Write ID as VID:PID, optionally followed by Manufacturer:Product, e.g. ID 046D:C31C Logitech:Keyboard");
					} else if (spec.args === "bleid" && !/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2} ./.test(arg)) {
						report(argFrom, end, "error", `Write ${word} as a MAC address and a name, e.g. ${word} AA:BB:CC:DD:EE:FF Keyboard`);
					}
					st = push("id", { kind: name, value: arg, active: isFirstLine });
					break;
				}
				case "none":
					if (space >= 0) report(argFrom, end, "warning", `${word} takes nothing after it.`);
					st = push(name === "WAIT_FOR_BUTTON_PRESS" ? "wait_button" : name.toLowerCase());
					break;
			}
			previous = st;
			continue;
		}

		// Mouse button on its own line.
		if (has(MOUSE_BUTTONS, word) && space < 0) {
			previous = push("click", { button: word });
			continue;
		}

		// Key line.
		const k = parseKeyLine(trimmed);
		const st = push("keys", { mods: k.mods, key: k.key, char: k.char && baseKeyOf(k.char), rawChar: k.char, source: trimmed });
		previous = st;
		if (k.key || (!k.rest && k.mods.length)) {
			const after = k.rest.slice(k.key ? k.key.length : 0).trim();
			if (k.key && after) report(start, end, "warning", `The Flipper presses ${[...k.mods, k.key].join("+")} and ignores "${after}".`);
			continue;
		}
		if (!k.char) continue;

		const unknown = /^\S+/.exec(k.rest)[0];
		const pressed = showChar(baseKeyOf(k.char));
		const prefix = k.mods.length ? `${k.mods.join("+")}+` : "";
		if (!isTypable(k.char)) {
			report(start, end, "error", `The Flipper has no key for ${k.char}.`);
			continue;
		}
		if (unknown.length === 1 && k.rest.length === 1) {
			if (!k.mods.length && baseKeyOf(k.char) !== k.char)
				report(start, end, "warning", `On its own line, ${k.char} presses ${pressed}: the Flipper drops Shift here. Use STRING ${k.char} to type it.`);
			continue;
		}

		// Something the Flipper doesn't know: explain what it will really do.
		const upper = unknown.toUpperCase();
		let message;
		if (FOREIGN_MODIFIER.test(unknown)) {
			message = `The Flipper has no COMMAND or OPTION modifier: use GUI for Command and ALT for Option. As written it presses ${prefix}${pressed}.`;
		} else if (unknown.length === 1) {
			message = `The Flipper presses ${prefix}${pressed} and ignores the rest of the line.`;
		} else if (unknown === "INJECT_MOD") {
			message = "INJECT_MOD isn't needed on the Flipper: a modifier alone on a line (e.g. GUI) is pressed by itself. As written it presses 'i'.";
		} else if (has(DUCKY3_COMMANDS, unknown) || /^\$/.test(unknown) || /^[A-Z_][A-Z0-9_]*\(\)$/.test(unknown)) {
			message = `${unknown} is DuckyScript 3.0 (USB Rubber Ducky only). The Flipper has no variables, IF, WHILE or functions: it would just press ${pressed}.`;
		} else if (has(COMMANDS, upper) || has(KEYS, upper) || has(MODIFIERS, upper)) {
			message = `Commands are case-sensitive on the Flipper: write ${upper}. As written it presses ${prefix}${pressed}.`;
		} else if (k.mods.length) {
			message = `Unknown key ${unknown}. The Flipper would press ${prefix}${pressed} (only the first character).`;
		} else {
			message = `Unknown command ${unknown}. The Flipper would just press ${pressed}.`;
		}
		report(start, end, "error", message);
	}

	return { body, diagnostics };
}
