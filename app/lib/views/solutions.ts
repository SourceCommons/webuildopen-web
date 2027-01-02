import { t } from "../i18n/messages";
import { isUsable, reusable, type ItemCard, type Lang } from "../domain/types";
import type { Repository } from "../repository/types";
import { type ItemRef, itemRef } from "./present";

interface Match {
	id: string;
	title: string;
	href: string;
	label: string;
}

/** A project that can be offered as a solution. */
function asMatch(lang: Lang, item: ItemCard): Match {
	const { id, title, href } = itemRef(lang, item);
	return { id, title, href, label: reusable(item).map((type) => t(lang, `tag.${type}`)).join(", ") || t(lang, "tag.project") };
}

const canSolve = (item: ItemCard) => isUsable(item) && !item.outcome;

/** Published projects, for a typed name. */
export async function projectMatches(repository: Repository, lang: Lang, query: string): Promise<Match[]> {
	if (!query) return [];
	return (await repository.searchItems(query, true)).filter(canSolve).slice(0, 6).map((item) => asMatch(lang, item));
}

/** How many of one's own pages are offered before any search. */
const OWN = 6;

export interface Offering {
	query: string;
	matches: Match[];
	/** The page picked, still to confirm. */
	chosen: Match | null;
	/** The projects that this person looks after. */
	own: Match[];
}

/** What someone needs to offer a solution to this request: their own pages, a search, then the page picked. */
export async function offering(
	repository: Repository, lang: Lang, params: URLSearchParams, { already, maintained, max }: { already: string[]; maintained: ItemCard[]; max: number },
): Promise<Offering> {
	const query = (params.get("propose") ?? "").trim().slice(0, max);
	const id = params.get("solution") ?? "";
	const picked = /^[\w-]{1,100}$/.test(id) ? (await repository.getItems([id])).get(id) : undefined;
	return {
		query, matches: await projectMatches(repository, lang, query),
		chosen: picked && canSolve(picked) ? asMatch(lang, picked) : null,
		own: maintained.filter((item) => canSolve(item) && !already.includes(item.id)).slice(0, OWN).map((item) => asMatch(lang, item)),
	};
}

/** A page offered as a solution, and the link to take it out. */
export interface Solution {
	ref: ItemRef;
	link: string | null;
}
