/**
 * Keeps the description of the selected suggestion from covering the list.
 *
 * When there is no room beside the suggestion list (any phone in portrait),
 * CodeMirror lays the description box over the list, right under the selected
 * option, so the options below it can't be tapped. In that case this hides the
 * floating box and shows the description inside the selected row instead.
 * With room beside the list (tablets, landscape) nothing changes.
 *
 * Only DuckyScript and Flipper files get this: the config is part of their
 * language extensions. `autocompletion()` returns the same shared state, plugin
 * and keymap that Acode already installs, so only the two options below are
 * added. Acode doesn't set `positionInfo`, and `addToOptions` lists are joined.
 */
// Narrower than this beside the list, a description is a column of one or two words.
const MIN_SIDE_WIDTH = 220;

const INLINE = "ds-inline-info";

function positionInfo(view, list, option, info, space, tooltip) {
	const width = Math.max(info.right - info.left, MIN_SIDE_WIDTH);
	const spaceLeft = list.left - space.left;
	const spaceRight = space.right - list.right;
	const left = spaceRight < width && spaceLeft >= width;
	const fits = width <= (left ? spaceLeft : spaceRight);
	tooltip.classList.toggle(INLINE, !fits);
	if (!fits) return { style: "display: none", class: "cm-completionInfo-right-narrow" };
	const scaleY = (list.bottom - list.top) / tooltip.offsetHeight || 1;
	const scaleX = (list.right - list.left) / tooltip.offsetWidth || 1;
	const offset = Math.max(space.top, Math.min(option.top, space.bottom - (info.bottom - info.top))) - list.top;
	const maxWidth = Math.min(400, left ? spaceLeft : spaceRight);
	return { style: `top: ${offset / scaleY}px; max-width: ${maxWidth / scaleX}px`, class: left ? "cm-completionInfo-left" : "cm-completionInfo-right" };
}

/** The description as a hidden part of every row; CSS shows it on the selected row. */
const inlineDoc = {
	position: 90, // after the label and detail
	render(completion) {
		if (typeof completion.info !== "string" || !completion.info) return null;
		const el = document.createElement("div");
		el.className = "ds-completionDoc";
		el.textContent = completion.info;
		return el;
	},
};

const CSS = `
.ds-completionDoc{display:none}
.${INLINE} > ul > li[aria-selected]{flex-wrap:wrap}
.${INLINE} > ul > li[aria-selected] > .ds-completionDoc{display:block;flex:1 0 100%;width:100%;margin:2px 0 1px;
  white-space:normal;overflow-wrap:anywhere;font-size:.85em;line-height:1.35;opacity:.85}
`;

function injectStyles() {
	if (typeof document === "undefined" || document.getElementById("ducky-completion-info-css")) return;
	const style = document.createElement("style");
	style.id = "ducky-completion-info-css";
	style.textContent = CSS;
	document.head.append(style);
}

export function createCompletionInfo(autocomplete) {
	injectStyles();
	return autocomplete.autocompletion({ positionInfo, addToOptions: [inlineDoc] });
}

export { positionInfo as _positionInfo };
