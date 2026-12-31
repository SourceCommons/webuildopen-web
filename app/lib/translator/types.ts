import type { Lang, Localized, Provenance, WritingLang } from "../domain/types";

export interface Translation {
	text: string;
	provenance: Provenance;
}

export interface Translator {
	/** Null means "no translation yet": the original is then shown as it is. */
	translate(text: string, from: WritingLang, to: Lang): Promise<Translation | null>;
}

/**
 * Translates a group of fields into every interface language. A language is left
 * out as soon as one field has no translation, so a page never mixes two.
 */
export async function translateFields<Fields extends object>(
	translator: Translator,
	from: WritingLang,
	fields: Fields,
	langs: readonly Lang[],
): Promise<Localized<Fields>["translations"]> {
	const result: Localized<Fields>["translations"] = {};
	for (const to of langs) {
		if (to === from) continue;
		const translated: Record<string, string> = {};
		let provenance: Provenance = "reviewed";
		let complete = true;
		for (const [name, text] of Object.entries(fields) as [string, string][]) {
			const translation = text ? await translator.translate(text, from, to) : { text, provenance };
			if (!translation) {
				complete = false;
				break;
			}
			translated[name] = translation.text;
			if (translation.provenance === "automatic") provenance = "automatic";
		}
		if (complete) result[to] = { fields: translated as Fields, provenance };
	}
	return result;
}
