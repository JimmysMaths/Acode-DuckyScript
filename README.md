# DuckyScript for Acode

Editor support and a dry run for:
- **DuckyScript 3.0**, the payload language of the Hak5 USB Rubber Ducky
- **Flipper Zero BadUSB** scripts (Momentum firmware)

DuckyScript opens automatically for `.ducky`, `.dd` and `payload.txt` files, and for any `.txt` file in a folder named `ducky` or `payload`. Flipper scripts open in Flipper mode when the `.txt` file is in a folder named `badusb`, the same name as on the Flipper's SD card. Folder names ignore upper/lower case, and only the folder the file is directly in counts (`ducky/test.txt` yes, `ducky/old/test.txt` no).

> Picking a language from Acode's language menu applies it to **every file with that extension**. So for a script outside these folders, choosing **DuckyScript** or **Flipper BadUSB** turns all `.txt` files into that mode, and the folder rules stop applying, until you choose **Text** again. Keeping scripts in a `ducky`, `payload` or `badusb` folder avoids that.

## Features

- **Syntax highlighting** for commands, keys and modifiers, `$variables`, internal `$_VARIABLES`, `#DEFINES`, numbers, operators, `REM` / `REM_BLOCK` comments, and `STRING` / `STRINGLN` text and blocks. `#DEFINE` references inside typed text are highlighted too.
- **Autocomplete** that depends on where you are:
  - at the start of a line: commands, keys, your functions, and snippets (`IF … END_IF`, `WHILE` counter loop, `FUNCTION`, `STRING` block, per-OS branches, payload header…)
  - after `GUI` / `CTRL` / `HOLD`: keys and modifiers
  - after `ATTACKMODE`: `HID`, `STORAGE`, `VID_` and the other options
  - in conditions and expressions: your `$variables`, `#DEFINES`, functions, internal variables and constants
  - in `STRING` text: only `#DEFINES`, when you type `#`
- **Live error checking**:
  - blocks that are never closed or don't match (`IF`, `WHILE`, `FUNCTION`, `REM_BLOCK`, `STRING` …)
  - variables used without `VAR`, undefined `#DEFINES`, unknown functions
  - unknown commands and keys, with "did you mean" suggestions (`LED_RED` → `LED_R`, `FAILED` → `FAIL()`)
  - bad expressions, `=` used where `==` was meant, numbers over 65535
  - `REPEAT 4 TAB` (`REPEAT` repeats the *previous* line), bad `ATTACKMODE` options, `#` comments
  - `IF_DEFINED_TRUE` is evaluated the way the compiler does it, so only the active branch is checked
- **Auto-indent** inside blocks. `END_IF` / `ELSE` snap back into place as you type them.
- **Toggle comment** inserts `REM`.

## Dry run (▶)
Tap the **▶** button in the header while a DuckyScript file is open, or use **Command palette → "DuckyScript: Dry run" (works for Flipper scripts too)**. Nothing is sent to any device: the payload runs in a simulator that shows:
- a **target screen** with the typed text and pressed keys (`GUI+r`, `CTRL+s`…)
- a **timeline** of every action and delay. Tap a row to jump to its line in the editor.
- the **LED** colour, **ATTACKMODE**, Caps/Num/Scroll Lock state, elapsed payload time and current line

Controls: Play / Pause / Replay, step one action (⏭), restart (↺), speed (1×, 4×, 16×, Instant) and **Button** to simulate pressing the Ducky's button (`WAIT_FOR_BUTTON_PRESS`, `BUTTON_DEF`).

**⚙ Settings** pick the simulated host OS (what `$_OS` and the OS-detection extension report), the lock-key states at start, the random seed (`$_RANDOM_*` repeats exactly with the same seed), and whether waits such as `WAIT_FOR_CAPS_ON` continue automatically.

What the Hak5 documentation says, and the dry run follows:
- Trailing spaces after `STRING` are not typed (the checker warns about them).
- The shortest `DELAY` is 20 ms.
- Pressing the button with no `BUTTON_DEF` stops the payload and turns the Ducky into a flash drive (arming mode).

Limits of the simulation:
- It can't know what the target computer does. A `GUI r` doesn't really open a Run box, and `$_OS` comes from the Settings instead of real detection.
- Runs stop after 1,000,000 steps, which catches endless `WHILE TRUE` loops.
- `$_EXFIL` / storage commands are logged but nothing is written.

## Flipper Zero BadUSB (Momentum)
The Flipper runs a simpler language: DuckyScript 1.0 plus its own commands (`ID`, `STRING_DELAY`, `ALTCHAR`, `ALTSTRING`, `SYSRQ`, `MEDIA`, `GLOBE`, mouse commands, `WAIT_FOR_BUTTON_PRESS`). Variables, `IF`, `WHILE` and functions don't exist there.

The Flipper never reports an unknown line. It presses the first key of the line and moves on, so `IF ($X == 1) THEN` types `i`. Flipper mode checks for these mistakes and tells you what the Flipper would really do:
- DuckyScript 3.0 code (`VAR`, `IF`, `$variables`, `STRING` blocks…)
- `COMMAND`/`OPTION` (use `GUI`/`ALT`), `INJECT_MOD` (not needed), lowercase commands
- `DELAY 0` and `REPEAT 0` (the script stops with an error), `REPEAT 37 TAB` (the TAB is ignored)
- `ID` that isn't on the first line, unknown keys and `MEDIA` keys, `RELEASE` with nothing held, more than 5 held keys
- a capital letter or symbol alone on a line (`A` presses `a`, `!` presses `1`), trailing spaces, characters the Flipper can't type

The **▶ dry run** follows Momentum's BadUSB code: `DEFAULT_DELAY` after every line (REM lines too), `STRING_DELAY`, `REPEAT`, the 5-key hold limit, and error stops. **OK** continues a `WAIT_FOR_BUTTON_PRESS`; pressing it while a script runs stops it, like on the Flipper.

## Keyboard layouts
A Ducky or Flipper doesn't send letters. It sends key positions, and the target computer turns them into characters with its own keyboard layout. If the two layouts differ, the target types something else: a US payload on a German PC types `Tzped` for `Typed`.

In the dry run's ⚙ settings:
- **Compiled for** (Ducky): the layout you picked in Payload Studio or the encoder.
- **Flipper layout** (Flipper): the layout chosen in the BadUSB app's config. **Load .kl…** uses a layout file from your Flipper's SD card (`badusb/assets/layouts/`), copied to your phone.
- **Target computer's keyboard layout**: the layout of the machine you are testing.

The status bar shows `⌨ en-US` when both match and `⌨ en-US → de-DE` (in orange) when they don't. Typed text is shown the way the target would see it, and the timeline shows what was sent next to what appears. Characters the device's layout has no key for are skipped with a warning. Shortcuts follow key positions too: `CTRL a` from a US payload is `CTRL q` on a French PC.

Built-in layouts: English (US, US international, UK), German, Swiss German, Swiss French, French, Belgian, Spanish, Italian, Portuguese, Brazilian, Swedish, Norwegian, Danish, Dvorak and Colemak. Dead keys (`^ ´ ` ~ ¨`) work the way each device sends them: the Ducky sends the dead key followed by a space so `^` comes out alone, while the Flipper sends only the dead key, so it joins the next letter (`^a` → `â`). `ALTCHAR` and `ALTSTRING` don't depend on the layout.

### Seeing problems on a phone
On touch screens Acode hides the wavy underlines under errors. You can still see problems in two ways:
- markers in the left gutter (*Settings → Editor → Lint gutter*)
- **Command palette → "DuckyScript: Show problems"**, which lists every issue. Tap one to jump to it.

## Requirements
Acode **1.13.8** or newer, which uses the CodeMirror 6 editor.

## Install
Download `plugin.zip` from the [latest release](https://github.com/JimmysMaths/Acode-DuckyScript/releases/latest), then in Acode open **Plugins → + → Local** and pick the file.

To build it yourself, see [DEVELOPING.md](https://github.com/JimmysMaths/Acode-DuckyScript/blob/main/DEVELOPING.md).

## Feedback
Found a bug or have an idea? [Open an issue](https://github.com/JimmysMaths/Acode-DuckyScript/issues). Pull requests are welcome: see [CONTRIBUTING.md](https://github.com/JimmysMaths/Acode-DuckyScript/blob/main/CONTRIBUTING.md).

## Responsible use
Only run payloads on machines you own or are authorized to test.

## License
[MIT](https://github.com/JimmysMaths/Acode-DuckyScript/blob/main/LICENSE) © 2026 Jimmy
