/**
 * DuckyScript 3.0 language catalog.
 *
 * Single source of truth for the highlighter, autocomplete, linter and
 * (later) the dry-run interpreter. Built from Hak5's official example
 * payloads and test suite (github.com/hak5/usbrubberducky-payloads).
 *
 * `args` describes what follows the command on the same line:
 *   none     nothing
 *   text     free text, typed literally (STRING family); empty opens a block
 *   expr     an integer/boolean expression
 *   keys     one or more key / modifier names
 *   var      a single $variable
 *   raw      anything; not checked
 *   attack   ATTACKMODE options
 */

/** @typedef {{ args: string, doc: string, group: string, block?: string, optionalArgs?: boolean, alias?: string }} CommandSpec */

/** @type {Record<string, CommandSpec>} */
export const COMMANDS = {
	// Comments
	REM: { args: "raw", optionalArgs: true, group: "comment", doc: "Line comment. Ignored by the compiler." },
	REM_BLOCK: { args: "raw", optionalArgs: true, group: "comment", block: "END_REM", doc: "Starts a multi-line comment, closed by END_REM." },
	END_REM: { args: "none", group: "comment", doc: "Closes a REM_BLOCK." },

	// Keystroke injection
	STRING: { args: "text", optionalArgs: true, group: "inject", block: "END_STRING", doc: "Types the text that follows. On its own line, starts a block of lines to type, closed by END_STRING." },
	STRINGLN: { args: "text", optionalArgs: true, group: "inject", block: "END_STRINGLN", doc: "Types the text, then presses ENTER. On its own line, starts a block where every line is typed followed by ENTER, closed by END_STRINGLN." },
	STRING_POWERSHELL: { args: "text", optionalArgs: true, group: "inject", block: "END_STRING", doc: "STRING block variant for PowerShell code (Payload Studio). Closed by END_STRING." },
	STRINGLN_POWERSHELL: { args: "text", optionalArgs: true, group: "inject", block: "END_STRINGLN", doc: "STRINGLN block variant for PowerShell code (Payload Studio). Closed by END_STRINGLN." },
	STRING_BASH: { args: "text", optionalArgs: true, group: "inject", block: "END_STRING", doc: "STRING block variant for Bash code (Payload Studio). Closed by END_STRING." },
	STRINGLN_BASH: { args: "text", optionalArgs: true, group: "inject", block: "END_STRINGLN", doc: "STRINGLN block variant for Bash code (Payload Studio). Closed by END_STRINGLN." },
	STRING_BLOCK: { args: "none", group: "inject", block: "END_STRING", doc: "Starts a STRING block, closed by END_STRING." },
	STRINGLN_BLOCK: { args: "none", group: "inject", block: "END_STRINGLN", doc: "Starts a STRINGLN block, closed by END_STRINGLN." },
	END_STRING: { args: "none", group: "inject", doc: "Closes a STRING block." },
	END_STRINGLN: { args: "none", group: "inject", doc: "Closes a STRINGLN block." },

	// Timing
	DELAY: { args: "expr", group: "timing", doc: "Waits the given number of milliseconds. Accepts a number, a DEFINE, a $variable or an expression." },
	DEFAULT_DELAY: { args: "expr", group: "timing", doc: "Sets a delay in ms added after every command." },
	DEFAULTDELAY: { args: "expr", group: "timing", alias: "DEFAULT_DELAY", doc: "Alias of DEFAULT_DELAY." },
	REPEAT: { args: "expr", group: "timing", doc: "Repeats the previous command N times (DuckyScript 1.0 style; prefer WHILE in 3.0)." },

	// Declarations
	DEFINE: { args: "raw", group: "decl", doc: "DEFINE #NAME value: compile-time constant. Every later occurrence of #NAME is replaced by value." },
	VAR: { args: "raw", group: "decl", doc: "VAR $NAME = expression: declares an unsigned 16-bit integer or boolean variable." },
	FUNCTION: { args: "raw", group: "decl", block: "END_FUNCTION", doc: "FUNCTION NAME(): starts a function, closed by END_FUNCTION. Call it with NAME()." },
	END_FUNCTION: { args: "none", group: "decl", doc: "Closes a FUNCTION." },
	RETURN: { args: "expr", optionalArgs: true, group: "decl", doc: "Inside a FUNCTION: returns a value to the caller. Outside one, it is the RETURN key (same as ENTER)." },
	EXTENSION: { args: "raw", group: "decl", block: "END_EXTENSION", doc: "EXTENSION NAME: a reusable block of library code (e.g. OS_DETECT), closed by END_EXTENSION." },
	END_EXTENSION: { args: "none", group: "decl", doc: "Closes an EXTENSION." },

	// Control flow
	IF: { args: "raw", group: "flow", block: "END_IF", doc: "IF (condition) THEN … [ELSE IF (condition) THEN …] [ELSE …] END_IF" },
	ELSE: { args: "raw", optionalArgs: true, group: "flow", doc: "ELSE, or ELSE IF (condition) THEN, inside an IF block." },
	END_IF: { args: "none", group: "flow", doc: "Closes an IF block." },
	WHILE: { args: "expr", group: "flow", block: "END_WHILE", doc: "WHILE (condition) … END_WHILE: repeats while the condition is TRUE." },
	END_WHILE: { args: "none", group: "flow", doc: "Closes a WHILE loop." },
	IF_DEFINED_TRUE: { args: "raw", group: "flow", block: "END_IF_DEFINED", doc: "IF_DEFINED_TRUE #NAME: compile-time IF; keeps the block only when the DEFINE is TRUE." },
	IF_NOT_DEFINED_TRUE: { args: "raw", group: "flow", block: "END_IF_DEFINED", doc: "IF_NOT_DEFINED_TRUE #NAME: compile-time IF; keeps the block only when the DEFINE is not TRUE." },
	ELSE_DEFINED: { args: "none", group: "flow", doc: "ELSE branch of IF_DEFINED_TRUE / IF_NOT_DEFINED_TRUE." },
	END_IF_DEFINED: { args: "none", group: "flow", doc: "Closes IF_DEFINED_TRUE / IF_NOT_DEFINED_TRUE." },

	// Holding keys / low-level injection
	HOLD: { args: "keys", group: "keys", doc: "Holds a key or modifier down until RELEASE." },
	RELEASE: { args: "keys", optionalArgs: true, group: "keys", doc: "Releases a held key or modifier." },
	INJECT_MOD: { args: "none", group: "keys", doc: "Makes the next line's modifier (e.g. GUI) be pressed on its own." },
	INJECT_VAR: { args: "var", group: "keys", doc: "Types the keycode stored in a $variable." },
	KEY_DOWN: { args: "raw", group: "keys", doc: "Low level: presses the raw HID keycode (hex)." },
	KEY_UP: { args: "raw", group: "keys", doc: "Low level: releases the raw HID keycode (hex)." },
	MOD_DOWN: { args: "raw", group: "keys", doc: "Low level: presses a raw modifier byte (hex)." },
	MOD_UP: { args: "raw", group: "keys", doc: "Low level: releases a raw modifier byte (hex)." },
	MOD_KEY_DOWN: { args: "raw", group: "keys", doc: "Low level: presses a raw modifier + keycode pair (hex)." },
	MOD_KEY_UP: { args: "raw", group: "keys", doc: "Low level: releases a raw modifier + keycode pair (hex)." },
	INJECT: { args: "raw", group: "keys", doc: "Low level: injects a raw modifier + keycode pair (hex)." },
	RESET: { args: "none", group: "keys", doc: "Low level: releases all keys." },

	// Randomization
	RANDOM_LOWERCASE_LETTER: { args: "none", group: "random", doc: "Types a random lowercase letter." },
	RANDOM_UPPERCASE_LETTER: { args: "none", group: "random", doc: "Types a random uppercase letter." },
	RANDOM_LETTER: { args: "none", group: "random", doc: "Types a random letter." },
	RANDOM_NUMBER: { args: "none", group: "random", doc: "Types a random digit." },
	RANDOM_SPECIAL: { args: "none", group: "random", doc: "Types a random special character." },
	RANDOM_CHAR: { args: "none", group: "random", doc: "Types a random letter, digit or special character." },
	RANDOM_CHARACTER: { args: "none", group: "random", alias: "RANDOM_CHAR", doc: "Alias of RANDOM_CHAR." },

	// Device
	ATTACKMODE: { args: "attack", group: "device", doc: "Sets what USB device the Ducky appears as: HID, STORAGE, HID STORAGE, SERIAL or OFF, plus optional VID_/PID_/MAN_/PROD_/SERIAL_ values." },
	SAVE_ATTACKMODE: { args: "none", group: "device", doc: "Saves the current ATTACKMODE." },
	RESTORE_ATTACKMODE: { args: "none", group: "device", doc: "Restores the ATTACKMODE saved by SAVE_ATTACKMODE." },
	LED_OFF: { args: "none", group: "device", doc: "Turns the LED off." },
	LED_R: { args: "none", group: "device", doc: "Turns the LED red." },
	LED_G: { args: "none", group: "device", doc: "Turns the LED green." },
	BUTTON_DEF: { args: "none", group: "device", block: "END_BUTTON", doc: "Code run when the button is pressed, closed by END_BUTTON." },
	END_BUTTON: { args: "none", group: "device", doc: "Closes a BUTTON_DEF." },
	WAIT_FOR_BUTTON_PRESS: { args: "none", group: "device", doc: "Pauses until the button is pressed." },
	DISABLE_BUTTON: { args: "none", group: "device", doc: "Disables the button." },
	ENABLE_BUTTON: { args: "none", group: "device", doc: "Enables the button." },
	WAIT_FOR_CAPS_ON: { args: "none", group: "device", doc: "Waits until the host turns Caps Lock on." },
	WAIT_FOR_CAPS_OFF: { args: "none", group: "device", doc: "Waits until the host turns Caps Lock off." },
	WAIT_FOR_CAPS_CHANGE: { args: "none", group: "device", doc: "Waits until the host toggles Caps Lock." },
	WAIT_FOR_NUM_ON: { args: "none", group: "device", doc: "Waits until the host turns Num Lock on." },
	WAIT_FOR_NUM_OFF: { args: "none", group: "device", doc: "Waits until the host turns Num Lock off." },
	WAIT_FOR_NUM_CHANGE: { args: "none", group: "device", doc: "Waits until the host toggles Num Lock." },
	WAIT_FOR_SCROLL_ON: { args: "none", group: "device", doc: "Waits until the host turns Scroll Lock on." },
	WAIT_FOR_SCROLL_OFF: { args: "none", group: "device", doc: "Waits until the host turns Scroll Lock off." },
	WAIT_FOR_SCROLL_CHANGE: { args: "none", group: "device", doc: "Waits until the host toggles Scroll Lock." },
	SAVE_HOST_KEYBOARD_LOCK_STATE: { args: "none", group: "device", doc: "Saves the host's Caps/Num/Scroll Lock state." },
	RESTORE_HOST_KEYBOARD_LOCK_STATE: { args: "none", group: "device", doc: "Restores the saved Caps/Num/Scroll Lock state." },
	WAIT_FOR_STORAGE_ACTIVITY: { args: "none", group: "device", doc: "Waits until the host reads/writes the Ducky's storage." },
	WAIT_FOR_STORAGE_INACTIVITY: { args: "none", group: "device", doc: "Waits until storage activity stops." },
	EXFIL: { args: "var", group: "device", doc: "Writes a $variable's value to loot storage." },

	// Payload control
	STOP_PAYLOAD: { args: "none", group: "payload", doc: "Stops the payload." },
	RESTART_PAYLOAD: { args: "none", group: "payload", doc: "Restarts the payload from the beginning." },
	HIDE_PAYLOAD: { args: "none", group: "payload", doc: "Hides inject.bin and seed.bin from the storage." },
	RESTORE_PAYLOAD: { args: "none", group: "payload", doc: "Un-hides the payload files." },
};

/** Commands that close a block, mapped to the commands they can close. */
export const BLOCK_CLOSERS = Object.entries(COMMANDS).reduce((acc, [name, spec]) => {
	if (spec.block) (acc[spec.block] ||= []).push(name);
	return acc;
}, /** @type {Record<string, string[]>} */ ({}));

/** Modifier keys. */
export const MODIFIERS = {
	GUI: "Windows / Super / Command key.",
	WINDOWS: "Alias of GUI.",
	COMMAND: "Alias of GUI (macOS).",
	CTRL: "Control.",
	CONTROL: "Alias of CTRL.",
	ALT: "Alt.",
	OPTION: "Alias of ALT (macOS).",
	SHIFT: "Shift.",
	// DuckyScript 1.0 combo aliases
	"CTRL-ALT": "CTRL + ALT.",
	"CTRL-SHIFT": "CTRL + SHIFT.",
	"ALT-SHIFT": "ALT + SHIFT.",
	"ALT-GUI": "ALT + GUI.",
	"GUI-SHIFT": "GUI + SHIFT.",
	"GUI-CTRL": "GUI + CTRL.",
};

/** Named (non-modifier) keys. Single characters (a, r, F, 1, …) are also valid in combos. */
export const KEYS = (() => {
	const list = {
		ENTER: "Enter / Return.",
		RETURN: "Alias of ENTER (outside a FUNCTION).",
		ESCAPE: "Escape.",
		ESC: "Alias of ESCAPE.",
		TAB: "Tab.",
		SPACE: "Space bar.",
		BACKSPACE: "Backspace.",
		DELETE: "Delete.",
		DEL: "Alias of DELETE.",
		INSERT: "Insert.",
		HOME: "Home.",
		END: "End.",
		PAGEUP: "Page Up.",
		PAGEDOWN: "Page Down.",
		UPARROW: "Up arrow.",
		DOWNARROW: "Down arrow.",
		LEFTARROW: "Left arrow.",
		RIGHTARROW: "Right arrow.",
		UP: "Alias of UPARROW.",
		DOWN: "Alias of DOWNARROW.",
		LEFT: "Alias of LEFTARROW.",
		RIGHT: "Alias of RIGHTARROW.",
		LEFT_ARROW: "Alias of LEFTARROW.",
		RIGHT_ARROW: "Alias of RIGHTARROW.",
		UP_ARROW: "Alias of UPARROW.",
		DOWN_ARROW: "Alias of DOWNARROW.",
		CAPSLOCK: "Caps Lock.",
		NUMLOCK: "Num Lock.",
		SCROLLLOCK: "Scroll Lock.",
		PRINTSCREEN: "Print Screen.",
		PAUSE: "Pause.",
		BREAK: "Alias of PAUSE.",
		MENU: "Context menu key.",
		APP: "Alias of MENU.",
		KPAD_PLUS: "Keypad +.",
		KPAD_MINUS: "Keypad -.",
		KPAD_ASTERISK: "Keypad *.",
		KPAD_SLASH: "Keypad /.",
		KPAD_ENTER: "Keypad Enter.",
		KPAD_DOT: "Keypad .",
	};
	for (let i = 1; i <= 24; i++) list[`F${i}`] = `Function key F${i}.`;
	for (let i = 0; i <= 9; i++) list[`KPAD_${i}`] = `Keypad ${i}.`;
	return list;
})();

/** Built-in constants usable in expressions. */
export const CONSTANTS = {
	TRUE: "Boolean true (1).",
	FALSE: "Boolean false (0).",
	WINDOWS: "$_OS value: Windows.",
	MACOS: "$_OS value: macOS.",
	LINUX: "$_OS value: Linux.",
	CHROMEOS: "$_OS value: ChromeOS.",
	ANDROID: "$_OS value: Android.",
	IOS: "$_OS value: iOS.",
};

/** Internal ($_) variables. `ro` = read-only (set by the device). */
export const INTERNAL_VARS = {
	$_OS: { ro: false, doc: "Detected host OS, set by the OS_DETECT extension. Compare with WINDOWS, MACOS, LINUX, CHROMEOS, ANDROID, IOS." },
	$_HOST_CONFIGURATION_REQUEST_COUNT: { ro: false, doc: "How many USB configuration requests the host has sent (used for OS detection; reset it to 0 before ATTACKMODE)." },
	$_CURRENT_VID: { ro: true, doc: "The USB Vendor ID currently in use." },
	$_CURRENT_PID: { ro: true, doc: "The USB Product ID currently in use." },
	$_CURRENT_ATTACKMODE: { ro: true, doc: "The current ATTACKMODE." },
	$_CAPSLOCK_ON: { ro: true, doc: "TRUE when the host reports Caps Lock on." },
	$_NUMLOCK_ON: { ro: true, doc: "TRUE when the host reports Num Lock on." },
	$_SCROLLLOCK_ON: { ro: true, doc: "TRUE when the host reports Scroll Lock on." },
	$_SAVED_CAPSLOCK_ON: { ro: true, doc: "Caps Lock state saved by SAVE_HOST_KEYBOARD_LOCK_STATE." },
	$_SAVED_NUMLOCK_ON: { ro: true, doc: "Num Lock state saved by SAVE_HOST_KEYBOARD_LOCK_STATE." },
	$_SAVED_SCROLLLOCK_ON: { ro: true, doc: "Scroll Lock state saved by SAVE_HOST_KEYBOARD_LOCK_STATE." },
	$_RECEIVED_HOST_LOCK_LED_REPLY: { ro: true, doc: "TRUE once the host has sent a lock-key LED report." },
	$_BUTTON_ENABLED: { ro: false, doc: "Whether the button is enabled." },
	$_BUTTON_USER_DEFINED: { ro: false, doc: "TRUE when a BUTTON_DEF is defined. Set FALSE to fall back to the default button action." },
	$_BUTTON_PUSH_RECEIVED: { ro: false, doc: "TRUE once the button has been pressed. Set to FALSE to reset." },
	$_BUTTON_TIMEOUT: { ro: false, doc: "Button debounce timeout in ms." },
	$_SYSTEM_LEDS_ENABLED: { ro: false, doc: "Whether system LED feedback is enabled." },
	$_STORAGE_LEDS_ENABLED: { ro: false, doc: "Whether the LED shows storage activity." },
	$_INJECTING_LEDS_ENABLED: { ro: false, doc: "Whether the LED shows keystroke injection." },
	$_EXFIL_LEDS_ENABLED: { ro: false, doc: "Whether the LED shows exfiltration activity." },
	$_EXFIL_MODE_ENABLED: { ro: false, doc: "Enables keystroke-reflection exfiltration mode." },
	$_STORAGE_ACTIVITY_TIMEOUT: { ro: false, doc: "Inactivity time (ms) for WAIT_FOR_STORAGE_INACTIVITY." },
	$_STORAGE_ACTIVE: { ro: true, doc: "TRUE while the host is accessing storage." },
	$_JITTER_ENABLED: { ro: false, doc: "Adds random delays between keystrokes when TRUE." },
	$_JITTER_MAX: { ro: false, doc: "Maximum jitter delay in ms." },
	$_RANDOM_INT: { ro: true, doc: "A random integer between $_RANDOM_MIN and $_RANDOM_MAX." },
	$_RANDOM_MIN: { ro: false, doc: "Lower bound for $_RANDOM_INT." },
	$_RANDOM_MAX: { ro: false, doc: "Upper bound for $_RANDOM_INT." },
	$_RANDOM_SEED: { ro: true, doc: "The random seed (from seed.bin)." },
	$_RANDOM_LOWER_LETTER_KEYCODE: { ro: true, doc: "Keycode of a random lowercase letter (use with INJECT_VAR)." },
	$_RANDOM_UPPER_LETTER_KEYCODE: { ro: true, doc: "Keycode of a random uppercase letter (use with INJECT_VAR)." },
	$_RANDOM_LETTER_KEYCODE: { ro: true, doc: "Keycode of a random letter (use with INJECT_VAR)." },
	$_RANDOM_NUMBER_KEYCODE: { ro: true, doc: "Keycode of a random digit (use with INJECT_VAR)." },
	$_RANDOM_SPECIAL_KEYCODE: { ro: true, doc: "Keycode of a random special character (use with INJECT_VAR)." },
	$_RANDOM_CHAR_KEYCODE: { ro: true, doc: "Keycode of a random character (use with INJECT_VAR)." },
	$_PAYLOAD_PARSE_SPEED: { ro: false, doc: "Payload parse speed setting." },
};

/** ATTACKMODE options. Prefixed options take a value: VID_05AC, MAN_Apple, or _RANDOM. */
export const ATTACKMODE_FLAGS = {
	HID: "Keyboard.",
	STORAGE: "USB mass storage.",
	SERIAL: "USB serial.",
	OFF: "Disconnects from the host.",
};
export const ATTACKMODE_PREFIXES = {
	VID_: "USB Vendor ID, 4 hex digits (VID_05AC) or VID_RANDOM.",
	PID_: "USB Product ID, 4 hex digits (PID_021E) or PID_RANDOM.",
	MAN_: "Manufacturer string (MAN_Apple) or MAN_RANDOM.",
	PROD_: "Product string (PROD_Keyboard) or PROD_RANDOM.",
	SERIAL_: "Serial number (SERIAL_1337) or SERIAL_RANDOM.",
};

/** Binary operators, lowest precedence first. `^` is exponent in DuckyScript. */
export const BINARY_PRECEDENCE = [
	["||"],
	["&&"],
	["|"],
	["&"],
	["==", "!="],
	["<", ">", "<=", ">="],
	["<<", ">>"],
	["+", "-"],
	["*", "/", "%"],
	["^"],
];

/** `Object.hasOwn` needs Chrome 93; Acode plugins target Chrome 90. */
export const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

export const isKeyName = (word) =>
	has(KEYS, word) || has(MODIFIERS, word) || /^[\x21-\x7e]$/.test(word);
