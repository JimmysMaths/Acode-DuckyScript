/**
 * What the dry-run view needs to know about each device.
 */
import { parse } from "../language/parser.js";
import { parseFlipper } from "../flipper/parser.js";
import { FlipperRun } from "../flipper/interpreter.js";
import { DryRun } from "./interpreter.js";
import { Keyboard, klFromArray, layoutById } from "../layouts/keyboard.js";

/** The layout the device sends with. Flipper can use a custom .kl file. */
function payloadLayout(engine, settings) {
	const id = settings[engine.layoutKey] || "en-US";
	if (id === "kl" && engine.acceptsKl && settings.flipperKl?.data?.length === 256) {
		try {
			return klFromArray(settings.flipperKl.data, settings.flipperKl.name);
		} catch {
			/* broken file: fall back below */
		}
	}
	return layoutById(id === "kl" ? "en-US" : id);
}

export function keyboardFor(engine, settings) {
	return new Keyboard({ payload: payloadLayout(engine, settings), target: layoutById(settings.targetLayout || "en-US"), style: engine.id });
}

export const DUCKY_ENGINE = {
	id: "ducky",
	parse,
	create: (program, settings) => new DryRun(program, { ...settings, keyboard: keyboardFor(DUCKY_ENGINE, settings) }),
	layoutKey: "duckyLayout",
	layoutLabel: "Compiled for (encoder layout)",
	acceptsKl: false,
	buttonText: "Button",
	buttonTitle: "Press the Ducky's button",
	waitButtonText: "Press button",
	pressedText: "You pressed the button.",
	showLed: true,
	showAttackmode: true,
	showOs: true,
	showSeed: true,
	waitNote: "button, lock keys, storage",
	problemsNote: "The dry run skips lines it can't understand.",
};

export const FLIPPER_ENGINE = {
	id: "flipper",
	parse: parseFlipper,
	create: (program, settings) => new FlipperRun(program, { ...settings, keyboard: keyboardFor(FLIPPER_ENGINE, settings) }),
	layoutKey: "flipperLayout",
	layoutLabel: "Flipper layout (BadUSB config)",
	acceptsKl: true,
	buttonText: "OK",
	buttonTitle: "Press OK on the Flipper (while a script runs, OK stops it)",
	waitButtonText: "Press OK",
	pressedText: "You pressed OK: the Flipper stops the script.",
	showLed: false,
	showAttackmode: false,
	showOs: false,
	showSeed: false,
	waitNote: "WAIT_FOR_BUTTON_PRESS",
	problemsNote: "The dry run does what the Flipper would do with them.",
};
