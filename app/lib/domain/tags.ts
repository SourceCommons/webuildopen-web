import catalog from "~/content/tags.json";
import { fold, slugify } from "./text";
import type { Lang } from "./types";

/**
 * A topic of the short list everyone chooses from. Its identifier is a Wikidata item.
 * It also stands for the narrower subjects it covers, which older pages may still carry.
 */
export interface Topic {
	id: string; name: string; fr: string;
	/** Other words for it. They find the topic in a search and suggest it in a form. */
	terms: string[];
	/** Words too common in other senses to suggest it. They only find it in a search. */
	also: string[];
	covers: string[];
}

export const MAX_TAGS = 3;
export const TOPICS: Topic[] = catalog;

const byId = new Map(TOPICS.flatMap(topic => [topic.id, ...topic.covers].map(id => [id, topic] as const)));

export const topicName = (lang: Lang, topic: Topic) => lang === "fr" ? topic.fr : topic.name;

/** A community keyword carries its spelling in the id so every translation shares one address. */
export function keywordId(value: string) {
	const name = value.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
	const known = TOPICS.find(topic => [topic.name, topic.fr].some(label => fold(label) === fold(name)));
	return known?.id ?? "k:" + name;
}

export function keyword(id: string): Topic | undefined {
	const name = id.slice(2);
	if (!id.startsWith("k:") || [...name].length > 20 || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .+#_’'-]*$/u.test(name) || keywordId(name) !== id) return;
	return { id, name, fr: name, terms: [], also: [], covers: [] };
}

export const topicFor = (id: string) => byId.get(id) ?? keyword(id);

/** The address keeps the English name, in both languages. */
export const tagPath = (topic: Topic) => topic.id.startsWith("k:")
	? `/tags/~${encodeURIComponent(topic.name)}` : `/tags/${slugify(topic.name)}`;

/** A topic that was renamed or merged keeps its former name in `terms`. Older addresses ended with an identifier. */
export function topicAt(segment: string): Topic | undefined {
	if (segment.startsWith("~")) return keyword(keywordId(segment.slice(1)));
	return TOPICS.find(topic => slugify(topic.name) === segment)
		?? TOPICS.find(topic => [topic.fr, ...topic.terms].some(term => slugify(term) === segment))
		?? byId.get(/-(Q[1-9]\d*)$/.exec(segment)?.[1] ?? "");
}

/** The topic that stands for an identifier, or the identifier itself when it is unknown. */
export const topicId = (id: string) => byId.get(id)?.id ?? id;

/** The topics of a page, from the subjects stored with it. */
export function shownTags(ids: string[] = []): string[] {
	return [...new Set(ids.flatMap(id => topicFor(id)?.id ?? []))].slice(0, MAX_TAGS);
}

/** Every stored subject that a topic stands for. */
export const storedTags = (ids: string[]) => ids.flatMap(id => [id, ...byId.get(id)?.covers ?? []]);

/** What the database keeps next to the identifiers. */
export const tagDetails = (ids: string[]) => ids.flatMap(id => {
	const topic = topicFor(id);
	return topic ? [{ id, name: topic.name, fr: topic.fr }] : [];
});

export function tagRefs(lang: Lang, ids: string[] = []) {
	return shownTags(ids).flatMap(id => {
		const topic = topicFor(id);
		return topic ? [{ id, name: topicName(lang, topic), href: tagPath(topic) }] : [];
	});
}

const wordsOf = (topic: Topic) => [topic.name, topic.fr, ...topic.terms].map(fold);

export function matchingTags(query: string): string[] {
	const term = fold(query.trim());
	if (!term) return [];
	return TOPICS.filter(topic => [...wordsOf(topic), ...topic.also.map(fold)].some(value =>
		value === term || (term.length >= 3 && (" " + value).includes(" " + term)))).map(topic => topic.id);
}

const spaced = (text: string) => " " + fold(text).replace(/[^a-z0-9]+/g, " ") + " ";

// "J’ai" is not "AI", and "state of the art" is not art: short words only suggest when they hold a digit.
const suggests = (term: string) => term.length > 3 || /\d/.test(term);

/** Topics that a repository gives itself, word for word. */
export const topicsNamed = (words: string[]) => shownTags(words.flatMap(word => {
	const name = spaced(word);
	return TOPICS.find(topic => wordsOf(topic).some(term => spaced(term) === name))?.id ?? [];
}));

/** Topics named in a text, the first mentioned first. Only offered: people keep or change them. */
export function topicsIn(...texts: (string | undefined)[]): string[] {
	const source = spaced(texts.filter(Boolean).join(" . "));
	return TOPICS.map(topic => {
		const places = wordsOf(topic).filter(suggests).map(term => source.indexOf(spaced(term))).filter(index => index >= 0);
		return { id: topic.id, place: Math.min(...places) };
	}).filter(({ place }) => place < Infinity).toSorted((a, b) => a.place - b.place).slice(0, MAX_TAGS).map(({ id }) => id);
}
