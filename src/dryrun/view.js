/**
 * Dry-run screen: a simulated "target screen" showing what the Ducky would
 * type, an event log, and playback controls. Plain DOM, so it runs in Acode's
 * page and in a normal browser (used by the tests).
 *
 * createDryRunView({ source, filename, settings, onJump, onSettingsChange })
 *   -> { root, start(), destroy() }
 */
import { DUCKY_ENGINE } from "./engines.js";
import { OS_VALUES, describe, osName } from "./interpreter.js";
import { LAYOUT_OPTIONS } from "../layouts/keyboard.js";

const SPEEDS = [
	{ label: "1×", value: 1 },
	{ label: "4×", value: 4 },
	{ label: "16×", value: 16 },
	{ label: "Instant", value: Infinity },
];
const OS_LABELS = { WINDOWS: "Windows", MACOS: "macOS", LINUX: "Linux", CHROMEOS: "ChromeOS", ANDROID: "Android", IOS: "iOS" };
const TYPE_MS = 18; // animation time per typed character at 1×
const MAX_LOG_ROWS = 1500;
const MAX_SCREEN_CHARS = 100_000;
const INSTANT_BATCH = 500;

export const DEFAULT_SETTINGS = {
	os: "WINDOWS",
	capsLock: false,
	numLock: true,
	scrollLock: false,
	seed: 1337,
	autoContinue: false,
	speed: 1,
	duckyLayout: "en-US",
	flipperLayout: "en-US",
	flipperKl: null,
	targetLayout: "en-US",
};

const WAIT_ACTIONS = {
	button: "Press button",
	"caps-on": "Turn Caps Lock on",
	"caps-off": "Turn Caps Lock off",
	"caps-change": "Toggle Caps Lock",
	"num-on": "Turn Num Lock on",
	"num-off": "Turn Num Lock off",
	"num-change": "Toggle Num Lock",
	"scroll-on": "Turn Scroll Lock on",
	"scroll-off": "Turn Scroll Lock off",
	"scroll-change": "Toggle Scroll Lock",
	"storage-activity": "Simulate storage access",
	"storage-inactivity": "Continue",
};

/** Tiny hyperscript helper. */
function h(tag, props = {}, ...children) {
	const el = document.createElement(tag);
	for (const [k, v] of Object.entries(props || {})) {
		if (v === undefined || v === null || v === false) continue;
		if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
		else if (k === "className") el.className = v;
		else if (k === "text") el.textContent = v;
		else el.setAttribute(k, v === true ? "" : v);
	}
	for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
	return el;
}

const formatTime = (ms) => (ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${((ms % 60_000) / 1000).toFixed(0)} s`);

export function createDryRunView({ source, filename = "payload", settings: initial = {}, engine = DUCKY_ENGINE, onJump = () => {}, onSettingsChange = () => {}, pickKl = null }) {
	injectStyles();
	const settings = { ...DEFAULT_SETTINGS, ...initial };
	const program = engine.parse(source);
	const errors = program.diagnostics.filter((d) => d.severity === "error");
	const lineOf = (offset) => source.replace(/\r\n?/g, "\n").slice(0, offset).split("\n").length;

	let run;
	let state = "paused"; // paused | playing | waiting | ended
	let timer = null;
	let pendingWait = null;
	let logRows = 0;
	let screenChars = 0;
	let destroyed = false;
	let lastLine = 0;

	/* ---------------- DOM ---------------- */

	const $play = h("button", { className: "dr-btn dr-primary", title: "Play / pause", onclick: () => (state === "playing" ? pause() : play()) });
	const $step = h("button", { className: "dr-btn", title: "Step: run one event", "aria-label": "Step", text: "⏭", onclick: () => step() });
	const $restart = h("button", { className: "dr-btn", title: "Restart", "aria-label": "Restart", text: "↺", onclick: () => restart(true) });
	const $speed = h(
		"select",
		{ className: "dr-select", title: "Speed", onchange: (e) => setSetting("speed", Number(e.target.value)) },
		SPEEDS.map((s) => h("option", { value: String(s.value), selected: s.value === settings.speed, text: s.label })),
	);
	const $button = h("button", { className: "dr-btn", title: engine.buttonTitle, text: engine.buttonText, onclick: () => pressButton() });
	const $gear = h("button", { className: "dr-btn", title: "Simulation settings", "aria-label": "Settings", text: "⚙", onclick: () => $settings.classList.toggle("dr-hidden") });

	const $led = h("span", { className: "dr-led", title: "LED" });
	const $mode = h("span", { className: "dr-chip", title: "ATTACKMODE" });
	const $locks = h("span", { className: "dr-locks" });
	const $os = h("span", { className: "dr-chip", title: "Host OS" });
	const $time = h("span", { className: "dr-chip dr-time", title: "Simulated time (delays only)" });
	const $lineNo = h("span", { className: "dr-chip dr-muted" });
	const $kbd = h("span", { className: "dr-chip", title: "Keyboard layouts: device → target computer" });

	const $problems = errors.length
		? h(
				"details",
				{ className: "dr-problems" },
				h("summary", { text: `${errors.length} error${errors.length > 1 ? "s" : ""} in this script. ${engine.problemsNote}` }),
				errors.slice(0, 20).map((d) =>
					h("div", { className: "dr-problem", onclick: () => onJump(lineOf(d.from)) }, h("b", { text: `Line ${lineOf(d.from)}` }), ` ${d.message}`),
				),
			)
		: null;

	const osSelect = h(
		"select",
		{ className: "dr-select", onchange: (e) => setSetting("os", e.target.value, true) },
		Object.keys(OS_VALUES).map((os) => h("option", { value: os, selected: os === settings.os, text: OS_LABELS[os] })),
	);
	const check = (key, label) =>
		h("label", { className: "dr-check" }, h("input", { type: "checkbox", checked: settings[key], onchange: (e) => setSetting(key, e.target.checked, key !== "autoContinue") }), label);
	const seedInput = h("input", { className: "dr-input", type: "number", min: "0", max: "65535", value: String(settings.seed), onchange: (e) => setSetting("seed", Number(e.target.value) || 0, true) });
	const layoutOptions = (selected, extra = []) =>
		[...extra, ...LAYOUT_OPTIONS].map((l) => h("option", { value: l.id, selected: l.id === selected, text: l.name }));
	const payloadSelect = h(
		"select",
		{ className: "dr-select", onchange: (e) => setSetting(engine.layoutKey, e.target.value, true) },
		layoutOptions(settings[engine.layoutKey], engine.acceptsKl && settings.flipperKl ? [{ id: "kl", name: `File: ${settings.flipperKl.name}` }] : []),
	);
	const targetSelect = h("select", { className: "dr-select", onchange: (e) => setSetting("targetLayout", e.target.value, true) }, layoutOptions(settings.targetLayout));
	const loadKl = async () => {
		try {
			const kl = await pickKl();
			if (!kl) return;
			settings.flipperKl = kl;
			payloadSelect.replaceChildren(...layoutOptions("kl", [{ id: "kl", name: `File: ${kl.name}` }]));
			setSetting(engine.layoutKey, "kl", true);
		} catch (err) {
			addLog({ kind: "log", level: "error", line: 0, t: run.t, text: `Couldn't load the layout: ${err?.message || err}` });
		}
	};
	const $settings = h(
		"div",
		{ className: "dr-settings dr-hidden" },
		engine.showOs && h("div", { className: "dr-row" }, h("span", { text: "Target OS ($_OS)" }), osSelect),
		h(
			"div",
			{ className: "dr-row" },
			h("span", { text: engine.layoutLabel }),
			payloadSelect,
			engine.acceptsKl && pickKl && h("button", { className: "dr-btn", text: "Load .kl…", title: "Use a Flipper keyboard layout file", onclick: loadKl }),
		),
		h("div", { className: "dr-row" }, h("span", { text: "Target computer's keyboard layout" }), targetSelect),
		h("div", { className: "dr-row" }, h("span", { text: "Locks at start" }), check("capsLock", "Caps"), check("numLock", "Num"), check("scrollLock", "Scroll")),
		engine.showSeed && h("div", { className: "dr-row" }, h("span", { text: "Random seed" }), seedInput),
		h("div", { className: "dr-row" }, check("autoContinue", `Continue through waits automatically (${engine.waitNote})`)),
		h("div", { className: "dr-note", text: `Changing ${engine.showOs ? "layouts, OS, locks or seed" : "layouts or locks"} restarts the run. The device sends key positions, not letters: when its layout differs from the target's, the target types something else. Simulated time counts delays only, not typing speed.` }),
	);

	const $waitText = h("span");
	const $waitBtn = h("button", { className: "dr-btn dr-primary", onclick: () => resolveWait() });
	const $wait = h("div", { className: "dr-wait dr-hidden" }, $waitText, $waitBtn);

	const $caret = h("span", { className: "dr-caret" });
	const $screen = h("div", { className: "dr-screen", "aria-label": "Simulated target screen" }, $caret);
	const $log = h("div", { className: "dr-log" });

	const root = h(
		"div",
		{ className: "ducky-dryrun" },
		h("div", { className: "dr-toolbar" }, $play, $step, $restart, $speed, $button, $gear),
		h("div", { className: "dr-status" }, engine.showLed && $led, engine.showAttackmode && $mode, $locks, engine.showOs && $os, $kbd, $time, $lineNo),
		$settings,
		$problems,
		$wait,
		h("div", { className: "dr-label", text: `Target screen: ${filename}` }),
		$screen,
		h("div", { className: "dr-label", text: "Events (tap one to go to its line)" }),
		$log,
	);

	/* ---------------- rendering ---------------- */

	function updateStatus() {
		$play.textContent = state === "playing" ? "❚❚ Pause" : state === "ended" ? "↻ Replay" : "▶ Play";
		$step.disabled = state === "ended";
		$time.textContent = formatTime(run.t);
		const kb = run.options.keyboard;
		if (kb) {
			const from = kb.payload.fromKl ? kb.payload.name : kb.payload.id;
			$kbd.textContent = kb.same ? `⌨ ${from}` : `⌨ ${from} → ${kb.target.layout.id}`;
			$kbd.title = kb.same ? "Device and target use the same keyboard layout" : "The device's layout differs from the target's: some keys type other characters";
			$kbd.classList.toggle("dr-warn", !kb.same);
		}
		if (engine.showOs) $os.textContent = OS_LABELS[osName(run.internals.$_OS)] || osName(run.internals.$_OS);
		if (engine.showAttackmode) $mode.textContent = run.attackmode.length ? run.attackmode.join(" + ") : "OFF";
		$locks.replaceChildren(
			...[
				["caps", "Caps"],
				["num", "Num"],
				["scroll", "Scroll"],
			].map(([k, label]) => h("span", { className: `dr-lock${run.host[k] ? " dr-on" : ""}`, text: label })),
		);
		$lineNo.textContent = lastLine ? `Line ${lastLine}` : "";
	}

	function screenText(text) {
		const last = $caret.previousSibling;
		if (last && last.nodeType === 3) last.textContent += text;
		else $screen.insertBefore(document.createTextNode(text), $caret);
		screenChars += text.length;
		if (screenChars > MAX_SCREEN_CHARS) {
			const first = $screen.firstChild;
			if (first && first !== $caret) {
				screenChars -= first.textContent.length;
				first.remove();
			}
		}
	}

	function screenKey(keys) {
		const combo = keys.join("+");
		if (combo === "ENTER" || combo === "RETURN" || combo === "KPAD_ENTER") return screenText("\n");
		if (combo === "SPACE") return screenText(" ");
		if (combo === "TAB") return screenText("\t");
		if (combo === "BACKSPACE") {
			const last = $caret.previousSibling;
			if (last && last.nodeType === 3 && last.textContent) {
				last.textContent = last.textContent.slice(0, -1);
				screenChars--;
				return;
			}
		}
		$screen.insertBefore(h("span", { className: "dr-key", text: combo }), $caret);
	}

	function addLog(event) {
		const text = describe(event);
		const level = event.kind === "log" ? event.level : event.kind === "end" ? (event.reason === "done" ? "ok" : "warn") : event.kind;
		const row = h(
			"div",
			{ className: `dr-ev dr-ev-${level}`, onclick: event.line ? () => onJump(event.line) : undefined },
			h("span", { className: "dr-t", text: formatTime(event.t) }),
			h("span", { className: "dr-ln", text: event.line ? `L${event.line}` : "" }),
			h("span", { className: "dr-msg", text }),
		);
		const atBottom = $log.scrollHeight - $log.scrollTop - $log.clientHeight < 40;
		$log.append(row);
		if (++logRows > MAX_LOG_ROWS) {
			$log.firstChild.remove();
			logRows--;
		}
		if (atBottom) $log.scrollTop = $log.scrollHeight;
	}

	/** Apply one event to the screen; returns how long (real ms) to wait before the next. */
	function apply(event, animate) {
		if (event.line) lastLine = event.line;
		switch (event.kind) {
			case "type":
				if (!animate) screenText(event.text);
				break;
			case "key":
				screenKey(event.keys);
				break;
			case "hold":
			case "release":
				$screen.insertBefore(h("span", { className: "dr-key dr-hold", text: `${event.kind === "hold" ? "↓" : "↑"} ${event.keys.join("+")}` }), $caret);
				break;
			case "led":
				$led.dataset.color = event.color;
				break;
		}
		if (event.kind !== "delay" || !event.isDefault) addLog(event);
		$screen.scrollTop = $screen.scrollHeight;
	}

	/* ---------------- playback ---------------- */

	function clearTimer() {
		if (timer) clearTimeout(timer);
		timer = null;
	}

	function schedule(fn, ms) {
		clearTimer();
		timer = setTimeout(() => {
			timer = null;
			if (!destroyed) fn();
		}, ms);
	}

	function handle(event, animate) {
		apply(event, animate);
		if (event.kind === "wait") {
			startWait(event);
			return { stop: true };
		}
		if (event.kind === "end") {
			state = "ended";
			return { stop: true };
		}
		return { stop: false };
	}

	function pump() {
		if (state !== "playing") return;
		const speed = settings.speed;
		if (speed === Infinity) {
			for (let i = 0; i < INSTANT_BATCH; i++) {
				const next = run.next();
				if (next.done) {
					state = "ended";
					break;
				}
				if (handle(next.event, false).stop) break;
			}
			updateStatus();
			if (state === "playing") schedule(pump, 0);
			return;
		}
		const next = run.next();
		if (next.done) {
			state = "ended";
			updateStatus();
			return;
		}
		const event = next.event;
		if (event.kind === "type") {
			handle(event, true);
			updateStatus();
			typeOut(event.text, speed, () => schedule(pump, 0));
			return;
		}
		const { stop } = handle(event, false);
		updateStatus();
		if (stop) return;
		const wait = event.kind === "delay" ? Math.min(event.ms / speed, 10_000) : event.kind === "log" ? 0 : 60 / speed;
		schedule(pump, wait);
	}

	function typeOut(text, speed, done) {
		const perChar = TYPE_MS / speed;
		const chunk = Math.max(1, Math.ceil(4 / perChar)); // keep at least ~4 ms per timer tick
		let i = 0;
		const tick = () => {
			if (state !== "playing") {
				screenText(text.slice(i)); // finish instantly if paused mid-word
				return;
			}
			screenText(text.slice(i, i + chunk));
			i += chunk;
			if (i < text.length) schedule(tick, perChar * chunk);
			else done();
		};
		tick();
	}

	function play() {
		if (state === "ended") restart(false);
		if (state === "waiting") return;
		state = "playing";
		updateStatus();
		pump();
	}

	function pause() {
		clearTimer();
		if (state === "playing") state = "paused";
		updateStatus();
	}

	function step() {
		if (state === "waiting" || state === "ended") return;
		pause();
		const next = run.next();
		if (next.done) state = "ended";
		else handle(next.event, false);
		if (state === "playing") state = "paused";
		updateStatus();
	}

	function startWait(event) {
		const wasPlaying = state === "playing";
		state = "waiting";
		pendingWait = { event, resumePlaying: wasPlaying };
		$waitText.textContent = event.message;
		$waitBtn.textContent = event.what === "button" ? engine.waitButtonText : WAIT_ACTIONS[event.what] || "Continue";
		$wait.classList.remove("dr-hidden");
		if (settings.autoContinue) schedule(resolveWait, settings.speed === Infinity ? 0 : 500 / settings.speed);
	}

	function resolveWait() {
		if (!pendingWait) return;
		const { resumePlaying } = pendingWait;
		pendingWait = null;
		$wait.classList.add("dr-hidden");
		state = resumePlaying ? "playing" : "paused";
		updateStatus();
		if (resumePlaying) pump();
	}

	function pressButton() {
		if (pendingWait && pendingWait.event.what === "button") return resolveWait();
		const ok = run.pressButton();
		addLog({ kind: "log", level: "info", line: 0, t: run.t, text: ok ? engine.pressedText : "Button press ignored: the button is disabled." });
	}

	function restart(keepPlaying) {
		clearTimer();
		const wasPlaying = state === "playing";
		run = engine.create(program, settings);
		pendingWait = null;
		$wait.classList.add("dr-hidden");
		$screen.replaceChildren($caret);
		$log.replaceChildren();
		logRows = 0;
		screenChars = 0;
		lastLine = 0;
		delete $led.dataset.color;
		state = "paused";
		updateStatus();
		if (keepPlaying && wasPlaying) play();
	}

	function setSetting(key, value, needsRestart = false) {
		settings[key] = value;
		onSettingsChange({ ...settings });
		// A new speed applies from the next step; cancelling the timer here would cut off typing mid-word.
		if (needsRestart) restart(true);
	}

	restart(false);

	return {
		root,
		start: () => play(),
		destroy() {
			destroyed = true;
			clearTimer();
		},
		// for tests
		get state() {
			return state;
		},
		get screenText() {
			return $screen.textContent;
		},
	};
}

/* ---------------- styles ---------------- */

const CSS = `
.ducky-dryrun{display:flex;flex-direction:column;gap:8px;height:100%;box-sizing:border-box;padding:10px;
  color:var(--primary-text-color,#eee);background:var(--primary-color,#1e1e1e);font-family:var(--app-font-family,system-ui,sans-serif);overflow:hidden}
.ducky-dryrun *{box-sizing:border-box}
.dr-hidden{display:none!important}
.dr-toolbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.dr-toolbar .dr-primary{min-width:96px}
.dr-toolbar .dr-select{width:74px}
.dr-btn{min-height:42px;min-width:42px;padding:0 10px;border-radius:8px;border:1px solid var(--border-color,rgba(127,127,127,.3));
  background:transparent;color:inherit;font:inherit;font-size:14px}
.dr-btn:disabled{opacity:.4}
.dr-btn:active{background:var(--active-icon-color,rgba(127,127,127,.2))}
.dr-primary{background:var(--button-background-color,#39f);color:var(--button-text-color,#fff);border-color:transparent;font-weight:600}
.dr-select,.dr-input{min-height:42px;padding:0 6px;border-radius:8px;border:1px solid var(--border-color,rgba(127,127,127,.3));
  background:var(--secondary-color,#2a2a2a);color:var(--secondary-text-color,#eee);font:inherit;font-size:14px}
.dr-input{width:100px}
.dr-status{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:12px}
.dr-chip{padding:3px 8px;border-radius:999px;border:1px solid var(--border-color,rgba(127,127,127,.3))}
.dr-chip.dr-warn{border-color:#e0a030;color:#e0a030}
.dr-muted{opacity:.7}
.dr-time{font-variant-numeric:tabular-nums}
.dr-led{width:14px;height:14px;border-radius:50%;background:#555;box-shadow:inset 0 0 0 1px rgba(0,0,0,.4)}
.dr-led[data-color=red]{background:#ff3b30;box-shadow:0 0 8px #ff3b30}
.dr-led[data-color=green]{background:#34c759;box-shadow:0 0 8px #34c759}
.dr-locks{display:inline-flex;gap:3px}
.dr-lock{padding:3px 6px;border-radius:6px;opacity:.45;border:1px solid var(--border-color,rgba(127,127,127,.3))}
.dr-lock.dr-on{opacity:1;background:var(--active-color,#39f);color:#fff;border-color:transparent}
.dr-settings{display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:10px;border:1px solid var(--border-color,rgba(127,127,127,.3));font-size:14px}
.dr-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.dr-row>span:first-child{min-width:110px;opacity:.8}
.dr-check{display:inline-flex;gap:6px;align-items:center}
.dr-check input{width:20px;height:20px}
.dr-note{font-size:12px;opacity:.7}
.dr-problems{font-size:13px;padding:8px 10px;border-radius:10px;background:rgba(255,149,0,.12);border:1px solid rgba(255,149,0,.4)}
.dr-problems summary{cursor:pointer}
.dr-problem{padding:6px 0;border-top:1px solid var(--border-color,rgba(127,127,127,.2))}
.dr-wait{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:10px;border-radius:10px;
  background:rgba(52,120,246,.15);border:1px solid rgba(52,120,246,.5);font-size:14px}
.dr-label{font-size:11px;text-transform:uppercase;letter-spacing:.06em;opacity:.65;margin-top:2px}
.dr-screen{flex:0 0 32%;min-height:120px;overflow:auto;padding:10px;border-radius:10px;background:#0c0c0c;color:#e6e6e6;
  font-family:"Roboto Mono",ui-monospace,monospace;font-size:13px;line-height:1.5;white-space:pre-wrap;word-break:break-word;tab-size:4}
.dr-key{display:inline-block;margin:0 2px;padding:0 5px;border-radius:4px;background:#2d6cdf;color:#fff;font-size:11px;line-height:17px;vertical-align:1px}
.dr-key.dr-hold{background:#7a4cc2}
.dr-caret{display:inline-block;width:7px;height:1.1em;vertical-align:-2px;background:#e6e6e6;animation:dr-blink 1s steps(1) infinite}
@keyframes dr-blink{50%{opacity:0}}
.dr-log{flex:1 1 auto;min-height:80px;overflow:auto;border-radius:10px;border:1px solid var(--border-color,rgba(127,127,127,.3));font-size:12px}
.dr-ev{display:grid;grid-template-columns:52px 40px 1fr;gap:6px;padding:7px 8px;border-bottom:1px solid var(--border-color,rgba(127,127,127,.15))}
.dr-ev:active{background:var(--active-icon-color,rgba(127,127,127,.2))}
.dr-t,.dr-ln{opacity:.6;font-variant-numeric:tabular-nums}
.dr-msg{word-break:break-word}
.dr-ev-delay .dr-msg,.dr-ev-info .dr-msg{opacity:.75}
.dr-ev-key .dr-msg,.dr-ev-hold .dr-msg,.dr-ev-release .dr-msg{color:#7fb0ff}
.dr-ev-warn .dr-msg{color:#ff9f0a}
.dr-ev-error .dr-msg{color:#ff453a}
.dr-ev-ok .dr-msg{color:#30d158;font-weight:600}
.dr-ev-wait .dr-msg{color:#64a8ff;font-weight:600}
`;

function injectStyles() {
	if (document.getElementById("ducky-dryrun-styles")) return;
	document.head.append(h("style", { id: "ducky-dryrun-styles", text: CSS }));
}
