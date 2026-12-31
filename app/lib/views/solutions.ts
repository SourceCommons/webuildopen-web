import type { Lang } from "../domain/types";
import type { Repository } from "../repository/types";
import { itemRef } from "./present";

/** Only a published project can be proposed in a reply. */
export async function projectMatches(repository: Repository, lang: Lang, query: string) {
	if (!query) return [];
	const found = await repository.searchItems(query, true);
	return found.filter(item => item.type === "project" && !item.isMissing).slice(0, 6)
		.map(item => {
			const { id, title, href } = itemRef(lang, item);
			return { id, title, href };
		});
}
