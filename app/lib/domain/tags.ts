import catalog from "~/content/tags.json";
import { fold, slugify } from "./text";
import type { Lang } from "./types";

export interface TagInfo { id: string; name: string; fr: string; aliases?: string[] }
export const MAX_TAGS = 5;
export const TAGS: TagInfo[] = catalog;
export const tagById = new Map(TAGS.map(tag => [tag.id, tag]));
export const tagTerms = (tag: TagInfo) => [tag.name, tag.fr, ...tag.aliases ?? []].map(fold);

// The QID separates homonyms and survives a change to the English label.
export const tagPath = (lang: Lang, tag: TagInfo) => `/${lang}/tags/${encodeURIComponent(slugify(tag.name).toWellFormed())}-${tag.id}`;

export function tagRefs(lang: Lang, ids: string[] = [], extra: TagInfo[] = []) {
	return ids.flatMap(id => {
		const tag = tagById.get(id) ?? extra.find(one => one.id === id);
		return tag ? [{ id, name: tag.name, href: tagPath(lang, tag) }] : [];
	});
}

export function matchingTags(query: string, tags = TAGS) {
	const term = fold(query.trim());
	if (!term) return [];
	return tags.filter(tag => tagTerms(tag).some(value =>
		value === term || (term.length >= 3 && (" " + value).includes(" " + term))));
}
