import { TOPICS, topicFor, topicName } from "../domain/tags";
import { words } from "../domain/text";
import type { Lang } from "../domain/types";
import type { Repository } from "../repository/types";

export interface TagChoice {
	id: string;
	count: number;
	terms: [string, number][];
}

/** Learn which words distinguish each topic from projects in the rest of the catalogue.
 * A translation can supply more words, but never a second vote for a project. */
export function tagChoices(projects: Awaited<ReturnType<Repository["tagProjects"]>>, lang: Lang, editing?: string): TagChoice[] {
	const counts = new Map(TOPICS.map(topic => [topic.id, 0]));
	const frequency = new Map<string, number>();
	const weights = new Map<string, Map<string, number>>();
	for (const { id, texts, tags } of projects) {
		const terms = new Map<string, number>();
		for (const { title, summary } of texts) {
			for (const term of words(summary)) if (!terms.has(term)) terms.set(term, 1);
			for (const term of words(title)) terms.set(term, 2);
		}
		if (id !== editing) for (const term of terms.keys()) frequency.set(term, (frequency.get(term) ?? 0) + 1);
		for (const tag of new Set(tags)) {
			if (!topicFor(tag)) continue;
			counts.set(tag, (counts.get(tag) ?? 0) + 1);
			if (id === editing) continue;
			const support = weights.get(tag) ?? new Map<string, number>();
			for (const [word, weight] of terms) support.set(word, (support.get(word) ?? 0) + weight);
			weights.set(tag, support);
		}
	}
	const name = (id: string) => {
		const topic = topicFor(id);
		return topic ? topicName(lang, topic) : id;
	};
	return [...counts].map(([id, count]) => {
		const terms = [...weights.get(id) ?? []].map(([term, weight]): [string, number] => {
			const rarity = Math.log(1 + projects.length / (frequency.get(term) ?? 1));
			return [term, Math.round(100 * rarity * weight / Math.sqrt(count))];
		}).toSorted((a, b) => b[1] - a[1]).slice(0, 64);
		return { id, count, terms };
	}).toSorted((a, b) => b.count - a.count || name(a.id).localeCompare(name(b.id), lang));
}
