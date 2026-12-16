# Changelog

## 1.0.1
- Fixed: on phones, a suggestion's description covered the other suggestions so they couldn't be tapped. It now shows inside the selected row.

## 1.0.0
First release.

**DuckyScript 3.0 (USB Rubber Ducky)**
- Language mode for `.ducky`, `.dd` and `payload.txt` files, and for `.txt` files in a folder named `ducky` or `payload`.
- Syntax highlighting, including `REM_BLOCK` and `STRING` blocks and `#DEFINE` references inside typed text.
- Autocomplete: commands, keys, `ATTACKMODE` options, internal `$_` variables, your own variables, DEFINEs and functions, plus snippets.
- Live checks: unclosed blocks, undeclared variables, unknown commands (with "did you mean"), bad expressions, invalid `REPEAT` and `ATTACKMODE` usage, and rules from the Hak5 docs (trailing spaces after `STRING` aren't typed, `DELAY` below 20 ms, `VID_`/`PID_` and `MAN_`/`PROD_`/`SERIAL_` must be used together).
- Auto-indent inside `IF` / `WHILE` / `FUNCTION` / `BUTTON_DEF` blocks; `REM` comment toggling.
- "DuckyScript: Show problems" command.

**Flipper Zero BadUSB (Momentum)**
- "Flipper BadUSB" language with highlighting, autocomplete and checks based on Momentum's BadUSB source. `.txt` files in a `badusb` folder open in it automatically.
- Checks explain what the Flipper would really do with a mistake (e.g. `IF …` types `i`, `COMMAND SPACE` types `c`).

**Dry run (▶)**
- The header ▶ button (or the "Dry run" command) simulates the payload: target screen, timeline, LED / ATTACKMODE / lock-key status, speed control, stepping, the Ducky's button or the Flipper's OK button, and per-OS settings. Tap a timeline row to jump to its line.
- Passes Hak5's official DuckyScript test suite (101 of 101 checks). Includes arming mode when the button is pressed without a `BUTTON_DEF`.
- Flipper runs follow Momentum's timing (DEFAULT_DELAY after every line, STRING_DELAY, REPEAT) and error stops.
- **Keyboard layouts**: pick the layout the payload was made for (or load a Flipper `.kl` file) and the target computer's layout, and see what that computer would really type, including dead keys, AltGr, Caps Lock and shortcuts. 17 built-in layouts: en-US, US international, en-GB, de-DE, de-CH, fr-CH, fr-FR, fr-BE, es-ES, it-IT, pt-PT, pt-BR, sv-SE, nb-NO, da-DK, Dvorak, Colemak.
