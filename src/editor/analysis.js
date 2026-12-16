/**
 * Parse results cached per document, so the linter and autocomplete share
 * one parse per edit. CodeMirror `Text` objects are immutable, which makes
 * them safe WeakMap keys.
 */
import { parse } from "../language/parser.js";

const cache = new WeakMap();

/** @param {{ toString(): string }} doc a CodeMirror Text */
export function analyze(doc) {
	let result = cache.get(doc);
	if (!result) {
		result = parse(doc.toString());
		cache.set(doc, result);
	}
	return result;
}
