# Developing the DuckyScript plugin

## Build, test, install

```sh
npm install
npm test          # parser + editor tests (real CodeMirror, no browser needed)
npm run build     # writes dist/main.js and plugin.zip
npm run dev       # rebuild on save and serve on :3000
```

Two ways to install it in Acode (**Plugins → +**):
- **Local:** copy `plugin.zip` to the phone and pick it.
- **Remote:** run `npm run dev` (in Termux, or Acode's terminal), then enter `http://127.0.0.1:3000/plugin.zip`. Reinstall after each change.

To debug, open Acode's console with **Settings → Developer → Console**, or connect Chrome DevTools on a PC to `chrome://inspect`.

## Releasing
1. Update `version` in `plugin.json` and `package.json` (keep them the same) and add a `## x.y.z` section to `CHANGELOG.md`.
2. `npm run check`, commit, and push to `main`.
3. Tag and push: `git tag v1.0.0 && git push origin v1.0.0`.

The **Release** workflow checks that the tag matches `plugin.json`, runs the tests, builds `plugin.zip` and publishes a GitHub release with that version's changelog as notes. The **CI** workflow runs the tests and build on every push and pull request.

## Layout

```
src/
  main.js                plugin lifecycle: language, ▶ button, "Show problems" and "Dry run" commands
  language/              pure JS, no editor dependencies
    spec.js              the language catalog (commands, keys, $_ variables, ATTACKMODE options)
    parser.js            parse(text) → { body (syntax tree), diagnostics, symbols }
  editor/                CodeMirror glue; CM modules are passed in from acode.require
    highlight.js         StreamLanguage tokenizer + auto-indent
    completion.js        context-aware completions + snippets
    lint.js              diagnostics → @codemirror/lint
    analysis.js          one cached parse per document version
    runButton.js         header ▶ for DuckyScript files
    autoMode.js          .txt files by folder: "badusb" → Flipper BadUSB, "ducky"/"payload" → DuckyScript
  flipper/               Flipper Zero BadUSB (Momentum firmware)
    spec.js              commands and keys from the firmware tables
    parser.js            parseFlipper(text): reads lines like ducky_parse_line
    interpreter.js       FlipperRun simulator (same events as DryRun)
    editor.js            highlighting, completion, linting
  layouts/
    data.js              keyboard tables (4 rows × base/shift/altgr/shift+altgr layers, dead keys)
    keyboard.js          buildLayout, .kl reading, Keyboard (device layout → target layout)
  dryrun/
    interpreter.js       DryRun simulator (no DOM)
    engines.js           per-device settings for the view (Ducky / Flipper)
    view.js              dry-run UI
    page.js              Acode page wrapper
test/                    node --test suites
```

### Rules worth keeping
- **Never import `@codemirror/*` from `src/`.** Use `acode.require("@codemirror/…")` so the plugin shares Acode's instance. A second copy breaks `instanceof` checks and lint state. The npm `@codemirror/*` packages in `devDependencies` are only for tests.
- **Don't pass options to `linter()`.** `@codemirror/lint` merges every linter's config and throws on conflicts, and Acode's own linter already sets several options.
- **Target Chrome 90.** No `Object.hasOwn` (use `has()` from `spec.js`), no `Array.prototype.at`.
- **Number snippet fields** (`${1:i}`). `${10}` means "field 10", not the text "10".
- Acode hides in-text diagnostics on touch screens, so phone users see problems in the gutter or through the **DuckyScript: Show problems** command.

## Dry run
`parse()` returns the tree the simulator walks: `IF_DEFINED_TRUE` is already resolved, `DEFINE` values are in `symbols.defines`, and expressions are `num/bool/const/var/define/call/unary/binary` nodes.

- `src/dryrun/interpreter.js`: `new DryRun(program, options)`. `next()` yields one event at a time (`type`, `key`, `hold`, `release`, `delay`, `led`, `attackmode`, `wait`, `exfil`, `log`, `end`), each with `line` and payload time `t`. Values are unsigned 16-bit, `^` is power, and randomness uses a seeded PRNG. `pressButton()` simulates the button. No DOM, so it is tested in Node.
- `src/dryrun/view.js`: the UI (toolbar, status, settings, target screen, timeline). CSS is injected once.
- `src/dryrun/page.js`: opens an Acode `page`, stores settings in localStorage, and jumps to lines.
- `src/editor/runButton.js`: shows the header ▶ for DuckyScript files. It listens to each EditorFile's `canrun` / `run` events and calls `preventDefault()` so Acode skips its HTML preview. After a mode change it re-emits `file-loaded` so the header refreshes.

To check the simulator against Hak5's `examples/Tests/test-suite.txt`, run it through `DryRun` and look for `TESTS PASSED` in the typed text.

## Flipper BadUSB
The source of truth is Momentum's `applications/main/bad_usb/helpers/` (`ducky_script.c`, `ducky_script_commands.c`, `ducky_script_keycodes.c`). Facts worth keeping in mind:
- Lines are trimmed. The command ends at the first space and is case-sensitive.
- A line that isn't a command is a key line: modifiers (`CTRL CONTROL SHIFT ALT GUI WINDOWS`, joined by space or `-`), then a key name, or else the line's **first character** without Shift. Unknown words therefore press one key instead of failing.
- Numbers are read up to the first non-digit (`DELAY 500ms` = 500).
- The delay after a line is its own delay plus DEFAULT_DELAY, including REM, ID and REPEAT lines. Empty lines get none. After WAIT_FOR_BUTTON_PRESS there is no delay.
- Fatal errors: DELAY 0 or a bad number, REPEAT 0, an unknown MEDIA key, a 6th HOLD, RELEASE with nothing held, a bad ALTCHAR.

The Flipper's keyboard layouts (`.kl`) are GPL-licensed firmware files, so they are not bundled here. Users can load their own copy in the dry run.

## Keyboard layouts
- `src/layouts/data.js` holds our own tables, written from the standard layouts. Each row lists the characters on the keys whose HID usages are in `ROWS`. They were checked against Momentum's `.kl` files (outside the repo): every layout matches except **fr-BE** (`[` and `{` positions) and **Colemak** (`` ` `` / `~`), where our tables follow the OS layouts.
- A `.kl` file is 128 little-endian uint16s indexed by ASCII code: low byte = HID usage, high byte = modifier bits (0x02 Shift, 0x40 right Alt). HID 0x31 and 0x32 are the same key on PCs.
- `Keyboard.type(text, caps)` encodes with the payload layout and decodes with the target. Style `"ducky"` sends dead key + space for a lone dead character and builds accented letters from dead key + letter (like Hak5's encoder); `"flipper"` sends one stroke per character.
- Engines build the `Keyboard` from settings (`duckyLayout`, `flipperLayout`, `flipperKl`, `targetLayout`) and pass it to the simulators as `options.keyboard`. Without it the simulators type text unchanged.
