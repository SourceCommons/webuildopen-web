import type { Item, ItemCard, Lang } from "../domain/types";
import type { Repository } from "../repository/types";
import { type ItemRef, itemRef } from "./present";

/** The open requests of each project in a list, by the id of the project. */
export async function openRequests(repository: Repository, lang: Lang, items: Item[]): Promise<Record<string, ItemRef[]>> {
	const projects = new Set(items.filter((item) => item.type === "project" && !item.isMissing).map((item) => item.id));
	if (projects.size === 0) return {};
	const links = (await repository.linksOf([...projects])).filter((link) => link.verb === "needs" && projects.has(link.from));
	const found = await repository.getItems(links.map((link) => link.to));
	const open = links.flatMap((link) => {
		const request = found.get(link.to);
		return request?.isMissing && !request.outcome ? [{ project: link.from, ref: itemRef(lang, request) }] : [];
	});
	return Object.fromEntries([...Map.groupBy(open, (one) => one.project)].map(([project, all]) => [project, all.map((one) => one.ref)]));
}

/** Whether the page of a project says where to contribute, in any language. */
export function saysWhere(item: ItemCard): boolean {
	return [item.text.original, ...Object.values(item.text.translations).map(({ fields }) => fields)].some(({ todo }) => todo);
}
