import { matchingTags, storedTags, keywordId, keyword } from "../domain/tags";
import { parsePastedUrl } from "../domain/urls";
import type { Repository } from "../repository/types";

/** The same answers for the search page and for its text. */
export async function findItems(repository: Repository, query: string) {
	const address = parsePastedUrl(query);
	const ids = address ? [] : matchingTags(query);
	const custom = keywordId(query);
	if (!address && keyword(custom)) ids.push(custom);
	const [text, tagged] = await Promise.all([
		query ? repository.searchItems(query) : [],
		ids.length ? repository.listItems({ anyTags: storedTags(ids), stage: "any" }) : [],
	]);
	const used = ids.filter(id => tagged.some(item => item.tags?.includes(id)));
	const found = [...new Map([...text, ...tagged].map(item => [item.id, item])).values()];
	// A whole sentence rarely matches word for word: what comes closest is better than nothing.
	const items = found.length || !query || address ? found : await repository.similarItems(query, {});
	return { items, address, tagIds: used, close: !found.length && items.length > 0 };
}
