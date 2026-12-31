import { PROPER_NOUNS, TRANSLATIONS } from "~/content/demo/translations";
import type { Translator } from "./types";

const FROM_FRENCH = new Map(TRANSLATIONS.map(({ fr, en }) => [fr, en]));
const FROM_ENGLISH = new Map(TRANSLATIONS.map(({ fr, en }) => [en, fr]));

/** Knows the demonstration texts. Never makes up a translation. */
export const demoTranslator: Translator = {
	async translate(text, from, to) {
		if (PROPER_NOUNS.has(text)) return { text, provenance: "reviewed" };
		const known = from === "fr" ? FROM_FRENCH : from === "en" ? FROM_ENGLISH : null;
		const translated = to === from ? text : known?.get(text);
		return translated === undefined ? null : { text: translated, provenance: "reviewed" };
	},
};
