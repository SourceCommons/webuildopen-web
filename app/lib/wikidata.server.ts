import { z } from "zod";
import { tagById, type TagInfo } from "./domain/tags";
import type { Lang } from "./domain/types";
import { qid } from "./http/tags";

const word = z.object({ value: z.string() });
// MediaWiki sometimes serializes an empty map as [].
const emptyMap = z.tuple([]).transform(() => ({}));
const languages = z.object({ en: word.optional(), fr: word.optional() });
const entity = z.object({
	id: z.string().regex(qid), labels: languages, descriptions: emptyMap.or(languages).pipe(languages),
	aliases: z.preprocess(value => Array.isArray(value) ? {} : value, z.object({ en: z.array(word).optional(), fr: z.array(word).optional() })),
	sitelinks: z.record(z.string(), z.unknown()),
});
const hits = z.object({ search: z.array(z.object({ id: z.string().regex(qid) })) });

async function api(params: Record<string, string>, signal: AbortSignal) {
	const query = new URLSearchParams({ ...params, format: "json", formatversion: "2", maxlag: "5" });
	const response = await fetch("https://www.wikidata.org/w/api.php?" + query, {
		signal, headers: { "User-Agent": "WeBuildOpen/1.0 (https://webuildopen.com; contact@sourcecommons.com)" },
	});
	if (!response.ok) throw new Error("Wikidata unavailable");
	return response.json();
}

/** Resolve both languages in a single request, including an English name for French matches. */
async function entities(ids: string[], lang: Lang, signal: AbortSignal) {
	if (!ids.length) return [];
	const data = await api({
		action: "wbgetentities", ids: ids.join("|"), languages: "en|fr",
		props: "labels|aliases|descriptions|sitelinks", sitefilter: "enwiki|frwiki",
	}, signal);
	const { entities: rows } = z.object({ entities: z.record(z.string(), z.unknown()) }).parse(data);
	return ids.flatMap(id => {
		const item = entity.safeParse(rows[id]).data;
		const name = item?.labels.en?.value;
		if (!item || item.id !== id || !name || name.length > 120 || !(item.sitelinks.enwiki || item.sitelinks.frwiki)) return [];
		const fr = item.labels.fr?.value ?? name;
		const description = item.descriptions[lang]?.value ?? item.descriptions.en?.value;
		if (fr.length > 120 || /Wikimedia disambiguation page|page d.homonymie/i.test(description ?? "")) return [];
		const aliases = (["fr", "en"] as const).flatMap(code =>
			(item.aliases[code] ?? []).map(alias => alias.value).filter(value => value.length <= 80).slice(0, 3));
		return [{ id, name, fr, aliases, description: description?.slice(0, 150) }];
	});
}

export async function suggestTags(query: string, lang: Lang) {
	const signal = AbortSignal.timeout(4000);
	const results = await Promise.all([lang, lang === "fr" ? "en" : "fr"].map(async language => {
		const data = await api({ action: "wbsearchentities", search: query, language, type: "item", limit: "7" }, signal);
		return hits.parse(data).search.map(hit => hit.id);
	}));
	return entities([...new Set(results.flat())].slice(0, 12), lang, signal);
}

/** Never trust names sent by a browser. Keep saved tags editable during an outage. */
export async function resolveTags(ids: string[], saved: TagInfo[] = []): Promise<TagInfo[] | null> {
	const extra = ids.filter(id => !tagById.has(id));
	const known = saved.filter(tag => extra.includes(tag.id));
	const missing = extra.filter(id => !known.some(tag => tag.id === id));
	try {
		const fresh = await entities(missing, "en", AbortSignal.timeout(4500));
		if (fresh.length !== missing.length) return null;
		return [...known, ...fresh.map(({ id, name, fr, aliases }) => ({ id, name, fr, aliases }))];
	} catch {
		return null;
	}
}
