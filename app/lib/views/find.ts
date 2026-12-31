import { parsePastedUrl } from "../domain/urls";
import type { Repository } from "../repository/types";

/** The same answers for the search page and for its text. */
export async function findItems(repository: Repository, query: string) {
	const address = parsePastedUrl(query);
	const found = query ? await repository.searchItems(query) : [];
	// A whole sentence rarely matches word for word: what comes closest is better than nothing.
	const items = found.length || !query || address ? found : await repository.similarItems(query, {});
	return { items, address, close: !found.length && items.length > 0 };
}
