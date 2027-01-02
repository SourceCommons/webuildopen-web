import { t } from "../i18n/messages";
import { isUsable, type Lang } from "../domain/types";
import type { Repository } from "../repository/types";
import { itemRef } from "./present";

/** A suggestion offers a published project or resource without declaring a need. */
export async function projectMatches(repository: Repository, lang: Lang, query: string) {
	if (!query) return [];
	const found = await repository.searchItems(query, true);
	return found.filter(item => isUsable(item) && !item.outcome).slice(0, 6)
		.map(item => {
			const { id, title, href } = itemRef(lang, item);
			return { id, title, href, label: t(lang, `tag.${item.type}`) };
		});
}
