import { matchingTags } from "../domain/tags";
import { parsePastedUrl } from "../domain/urls";
import type { Repository } from "../repository/types";

/** The same answers for the search page and for its text. */
export async function findItems(repository: Repository, query: string) {
	const address = parsePastedUrl(query);
	const ids = address || !query ? [] : [...new Set([
		...matchingTags(query).map(tag => tag.id), ...await repository.matchingTagIds(query),
	])];
	const [text, tagged] = await Promise.all([
		query ? repository.searchItems(query) : [],
		ids.length ? repository.listItems({ anyTags: ids, stage: "any" }) : [],
	]);
	const used = ids.filter(id => tagged.some(item => item.tags?.includes(id)));
	const found = [...new Map([...text, ...tagged].map(item => [item.id, item])).values()];
	// A whole sentence rarely matches word for word: what comes closest is better than nothing.
	const items = found.length || !query || address ? found : await repository.similarItems(query, {});
	return { items, address, tagIds: used, tagDetails: tagged.flatMap(item => item.tagDetails ?? []), close: !found.length && items.length > 0 };
}
