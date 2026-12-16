/**
 * Flipper Zero BadUSB (Momentum firmware) command catalog.
 *
 * Taken from Momentum's applications/main/bad_usb/helpers/ducky_script_commands.c
 * and ducky_script_keycodes.c. The firmware matches names case-sensitively and
 * splits the command from its argument at the first space.
 *
 * args:
 *   none    nothing after the command
 *   text    rest of the line, typed as-is
 *   uint    decimal number (DELAY also needs > 0)
 *   key     key name, modifier, mouse button or one character
 *   char    key name or one character
 *   digits  decimal character code (ALTCHAR)
 *   media   one of MEDIA_KEYS
 *   xy      two integers, may be negative
 *   int     one integer, may be negative
 *   id      VID:PID [Manufacturer:Product]
 *   bleid   AA:BB:CC:DD:EE:FF Device name
 */

export const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

export const COMMANDS = {
	REM: { args: "text", group: "comment", doc: "Comment. The Flipper skips the rest of the line." },
	ID: { args: "id", group: "device", doc: "USB VID:PID and optional Manufacturer:Product, e.g. ID 046D:C31C Logitech:Keyboard. Only works on the first line." },
	BLE_ID: { args: "bleid", group: "device", doc: "Bluetooth MAC address and device name, e.g. BLE_ID AA:BB:CC:DD:EE:FF Keyboard. Only works on the first line." },
	BT_ID: { args: "bleid", group: "device", alias: "BLE_ID", doc: "Same as BLE_ID." },
	DELAY: { args: "uint", group: "timing", doc: "Waits this many milliseconds. Must be 1 or more." },
	DEFAULT_DELAY: { args: "uint", group: "timing", doc: "Adds this many milliseconds after every following line (REM lines too)." },
	DEFAULTDELAY: { args: "uint", group: "timing", alias: "DEFAULT_DELAY", doc: "Same as DEFAULT_DELAY." },
	STRING: { args: "text", group: "inject", doc: "Types the text after STRING. Trailing spaces are dropped." },
	STRINGLN: { args: "text", group: "inject", doc: "Types the text, then presses ENTER." },
	STRING_DELAY: { args: "uint", group: "timing", doc: "Milliseconds between keystrokes for the next STRING only." },
	STRINGDELAY: { args: "uint", group: "timing", alias: "STRING_DELAY", doc: "Same as STRING_DELAY." },
	DEFAULT_STRING_DELAY: { args: "uint", group: "timing", doc: "Milliseconds between keystrokes for every following STRING." },
	DEFAULTSTRINGDELAY: { args: "uint", group: "timing", alias: "DEFAULT_STRING_DELAY", doc: "Same as DEFAULT_STRING_DELAY." },
	REPEAT: { args: "uint", group: "timing", doc: "Runs the previous line this many more times." },
	SYSRQ: { args: "char", group: "keys", doc: "Sends a Linux Magic SysRq command: ALT + PRINTSCREEN + the key." },
	ALTCHAR: { args: "digits", group: "inject", doc: "Types one character by its code with ALT + numpad (Windows). Turns Num Lock on first." },
	ALTSTRING: { args: "text", group: "inject", doc: "Types text using ALT + numpad codes (Windows). Turns Num Lock on first." },
	ALTCODE: { args: "text", group: "inject", alias: "ALTSTRING", doc: "Same as ALTSTRING." },
	HOLD: { args: "key", group: "keys", doc: "Presses and holds a key, modifier or mouse button until RELEASE. Up to 5 at once." },
	RELEASE: { args: "key", group: "keys", doc: "Releases a key held with HOLD." },
	WAIT_FOR_BUTTON_PRESS: { args: "none", group: "flow", doc: "Pauses until you press OK on the Flipper." },
	MEDIA: { args: "media", group: "keys", doc: "Presses a media / consumer key such as VOLUME_UP or PLAY_PAUSE." },
	GLOBE: { args: "char", group: "keys", doc: "Presses a key together with the Fn/Globe key (Mac, iPad)." },
	MOUSEMOVE: { args: "xy", group: "mouse", doc: "Moves the mouse by x y (negative = left / up)." },
	MOUSE_MOVE: { args: "xy", group: "mouse", alias: "MOUSEMOVE", doc: "Same as MOUSEMOVE." },
	MOUSESCROLL: { args: "int", group: "mouse", doc: "Scrolls the mouse wheel (negative = up)." },
	MOUSE_SCROLL: { args: "int", group: "mouse", alias: "MOUSESCROLL", doc: "Same as MOUSESCROLL." },
};

/** Modifiers, in the order the firmware tries them. */
export const MODIFIERS = {
	CTRL: "Control.",
	CONTROL: "Same as CTRL.",
	SHIFT: "Shift.",
	ALT: "Alt (Option on a Mac).",
	GUI: "Windows key / Command on a Mac.",
	WINDOWS: "Same as GUI.",
};

const F_KEYS = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`F${i + 1}`, `Function key F${i + 1}.`]));

export const KEYS = {
	DOWNARROW: "Down arrow.",
	DOWN: "Down arrow.",
	LEFTARROW: "Left arrow.",
	LEFT: "Left arrow.",
	RIGHTARROW: "Right arrow.",
	RIGHT: "Right arrow.",
	UPARROW: "Up arrow.",
	UP: "Up arrow.",
	ENTER: "Enter / Return.",
	BREAK: "Pause/Break.",
	PAUSE: "Pause/Break.",
	CAPSLOCK: "Caps Lock.",
	DELETE: "Delete (forward).",
	BACKSPACE: "Backspace.",
	END: "End.",
	ESC: "Escape.",
	ESCAPE: "Escape.",
	HOME: "Home.",
	INSERT: "Insert.",
	NUMLOCK: "Num Lock.",
	PAGEUP: "Page Up.",
	PAGEDOWN: "Page Down.",
	PRINTSCREEN: "Print Screen.",
	SCROLLLOCK: "Scroll Lock.",
	SPACE: "Space.",
	TAB: "Tab.",
	MENU: "Context menu key.",
	APP: "Context menu key.",
	...F_KEYS,
};

export const MEDIA_KEYS = {
	POWER: "Power.",
	REBOOT: "Reboot.",
	SLEEP: "Sleep.",
	LOGOFF: "Log off.",
	EXIT: "App exit.",
	HOME: "App home.",
	BACK: "Back.",
	FORWARD: "Forward.",
	REFRESH: "Refresh.",
	SNAPSHOT: "Take a photo in a camera app.",
	PLAY: "Play.",
	PAUSE: "Pause.",
	PLAY_PAUSE: "Play / pause.",
	NEXT_TRACK: "Next track.",
	PREV_TRACK: "Previous track.",
	STOP: "Stop.",
	EJECT: "Eject.",
	MUTE: "Mute.",
	VOLUME_UP: "Volume up.",
	VOLUME_DOWN: "Volume down.",
	FN: "Fn/Globe key (Mac).",
	BRIGHT_UP: "Screen brightness up.",
	BRIGHT_DOWN: "Screen brightness down.",
};

export const MOUSE_BUTTONS = {
	LEFTCLICK: "Left mouse click.",
	LEFT_CLICK: "Left mouse click.",
	RIGHTCLICK: "Right mouse click.",
	RIGHT_CLICK: "Right mouse click.",
	MIDDLECLICK: "Middle mouse click.",
	MIDDLE_CLICK: "Middle mouse click.",
	WHEELCLICK: "Middle mouse click.",
	WHEEL_CLICK: "Middle mouse click.",
};

/** Most keys that can be held at once (firmware HID_KB_MAX_KEYS). */
export const MAX_HELD = 5;

/**
 * The key a lone character presses when the firmware drops Shift: on a line of
 * its own (or after modifiers) only the base key is sent, so "A" types "a" and
 * "!" types "1" (US layout).
 */
const SHIFTED = { "~": "`", "!": "1", "@": "2", "#": "3", $: "4", "%": "5", "^": "6", "&": "7", "*": "8", "(": "9", ")": "0", _: "-", "+": "=", "{": "[", "}": "]", "|": "\\", ":": ";", '"': "'", "<": ",", ">": ".", "?": "/" };
export const baseKeyOf = (ch) => (/[A-Z]/.test(ch) ? ch.toLowerCase() : SHIFTED[ch] || ch);

/** Characters the default (US) layout can type. */
export const isTypable = (ch) => ch === "\n" || (ch >= " " && ch <= "~");
