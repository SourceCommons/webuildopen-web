import { fold, words } from "./text";
import type { Item, ItemCard, ItemFields } from "./types";
import { parsePastedUrl, urlKey } from "./urls";

/** Every version of an item's text: the original and its translations. */
export function allFields(item: Item): ItemFields[] {
	return [
		item.text.original,
		...Object.values(item.text.translations).map((translation) => translation.fields),
	];
}

/** One letter added, left out, replaced or swapped with the next, after what both words share. */
function oneSlip(a: string, b: string, shared: number): boolean {
	const [left, right] = [a.slice(shared), b.slice(shared)];
	return left.slice(1) === right.slice(1) || left.slice(1) === right || left === right.slice(1)
		|| (left[0] === right[1] && left[1] === right[0] && left.slice(2) === right.slice(2));
}

/** 1 for the same word, less when only the beginning is shared, 0 otherwise. */
function closeness(a: string, b: string): number {
	if (a === b) return 1;
	const shortest = Math.min(a.length, b.length);
	let shared = 0;
	while (shared < shortest && a[shared] === b[shared]) shared++;
	// People rarely miss the first letter, and one digit makes another number.
	if (shared > 0 && shortest >= 5 && !/\d/.test(a + b) && oneSlip(a, b, shared)) return 0.7;
	if (shared < 4) return 0;
	return shared / Math.max(a.length, b.length) >= 0.6 ? 0.7 : 0;
}

function bestMatch(word: string, among: string[]): number {
	let best = 0;
	for (const candidate of among) best = Math.max(best, closeness(word, candidate));
	return best;
}

/** How well a text answers a query. Every word of the query must be found. */
function score(query: string, fields: ItemFields): number {
	const wanted = words(query);
	if (wanted.length === 0) return 0;
	const title = words(fields.title);
	const summary = words(fields.summary);
	const rest = words(`${fields.body} ${fields.already} ${fields.todo} ${fields.goal ?? ""}`);
	let total = 0;
	for (const word of wanted) {
		const best = Math.max(
			5 * bestMatch(word, title),
			2 * bestMatch(word, summary),
			bestMatch(word, rest),
		);
		if (best === 0) return 0;
		total += best;
	}
	if (fold(fields.title).startsWith(fold(query.trim()))) total += 3;
	return total / wanted.length;
}

/** Items that answer a query, best first, whatever the accents or language. */
export function searchItems<T extends Item>(items: T[], query: string): T[] {
	const url = parsePastedUrl(query);
	if (url) return items.filter((item) => item.url && urlKey(item.url) === urlKey(url));
	return items
		.map((item) => ({ item, score: Math.max(...allFields(item).map((f) => score(query, f))) }))
		.filter((entry) => entry.score > 0)
		.toSorted((a, b) => b.score - a.score)
		.map((entry) => entry.item);
}

/**
 * Share of the title's words found in an existing item, between 0 and 1. The
 * existing title weighs more than its description.
 */
export function resemblance(title: string, fields: ItemFields): number {
	const wanted = words(title);
	if (wanted.length === 0) return 0;
	const existing = words(fields.title);
	const description = words(`${fields.summary} ${fields.body}`);
	let total = 0;
	for (const word of wanted) {
		total += Math.max(bestMatch(word, existing), 0.5 * bestMatch(word, description));
	}
	const forward = total / wanted.length;
	const backward =
		existing.reduce((sum, word) => sum + bestMatch(word, wanted), 0) / Math.max(existing.length, 1);
	return Math.max(forward, backward * 0.9);
}

export const RESEMBLANCE_THRESHOLD = 0.45;

/** Fallback search when no page matches the whole query. */
export function similarItems<T extends Item>(items: T[], title: string, limit = 4): T[] {
	return items
		.map((item) => ({
			item,
			score: Math.max(...allFields(item).map((fields) => resemblance(title, fields))),
		}))
		.filter((entry) => entry.score >= RESEMBLANCE_THRESHOLD)
		.toSorted((a, b) => b.score - a.score)
		.slice(0, limit)
		.map((entry) => entry.item);
}

const DUPLICATE_THRESHOLD = 0.8;

/** Compare consecutive characters, ignoring differences in case, accents and separators. */
function titleCharacters(title: string): string[] {
	return Array.from(fold(title).replace(/[\s\p{Pd}_.']+/gu, ""));
}

/** Longest common substring as a share of the longer title. Titles have at most 80 characters. */
function titleOverlap(left: string[], right: string[]): number {
	const length = Math.max(left.length, right.length);
	if (Math.min(left.length, right.length) <= length * DUPLICATE_THRESHOLD) return 0;
	const runs = new Uint16Array(right.length + 1);
	let longest = 0;
	for (const letter of left) {
		// Work backwards so runs[i - 1] still belongs to the previous letter.
		for (let i = right.length; i > 0; i--) {
			runs[i] = letter === right[i - 1] ? runs[i - 1]! + 1 : 0;
			longest = Math.max(longest, runs[i]!);
		}
	}
	return longest / length;
}

/** Rank each page by its closest published title, independently of search results. */
export function duplicateIds(title: string, titles: { id: string; title: string }[], limit = 4): string[] {
	const name = titleCharacters(title);
	const scores = new Map<string, number>();
	for (const row of titles) {
		const overlap = titleOverlap(name, titleCharacters(row.title));
		if (overlap > DUPLICATE_THRESHOLD && overlap > (scores.get(row.id) ?? 0)) scores.set(row.id, overlap);
	}
	return [...scores].toSorted((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
}

/** Keep the order of the links when two pages have the same number of views. */
export function byVisits(items: ItemCard[]): ItemCard[] {
	return items.toSorted((a, b) => (b.stats?.visits ?? 0) - (a.stats?.visits ?? 0));
}

const interest = (item: ItemCard) => (item.isMissing || item.type === "build" ? item.neededBy : item.usedBy + item.users);

/** The ways to order a list. The first one is what a list does by itself. */
export const SORTS = ["use", "date", "views"] as const;
export type Sort = typeof SORTS[number];

export function sorted(items: ItemCard[], by: Sort): ItemCard[] {
	if (by === "views") return byVisits(items);
	return by === "date" ? items.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)) : items;
}

/** What is needed or used the most comes first, then the newest. */
export function byInterest(items: ItemCard[]): ItemCard[] {
	return items.toSorted((a, b) => interest(b) - interest(a) || b.createdAt.localeCompare(a.createdAt));
}
