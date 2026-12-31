import { expect, it } from "vitest";
import type { ItemCard, Link } from "~/lib/domain/types";
import type { Repository } from "~/lib/repository/types";
import { openRequests, saysWhere } from "~/lib/views/seeking";

const card = (id: string, more: Partial<ItemCard> = {}, todo = "") => ({
	id, type: "project", isMissing: false, slugs: { fr: id, en: id },
	text: { lang: "fr", original: { title: id, summary: "", body: "", already: "", todo }, translations: {} }, ...more,
}) as ItemCard;
const need = (from: string, to: string, verb = "needs") => ({ id: from + to, from, to, verb }) as Link;

it("lists the open requests of each project, never those already resolved nor other links", async () => {
	const atlas = card("atlas"), quiet = card("quiet");
	const pages = [atlas, quiet, card("birds", { type: "data", isMissing: true }), card("trees", { type: "data" })];
	const links = [need("atlas", "birds"), need("atlas", "trees"), need("quiet", "birds", "uses"), need("elsewhere", "birds")];
	const repository = {
		linksOf: async () => links,
		getItems: async (ids: string[]) => new Map(pages.filter(({ id }) => ids.includes(id)).map((one) => [one.id, one])),
	} as unknown as Repository;
	const requests = await openRequests(repository, "fr", [atlas, quiet]);
	expect(Object.entries(requests).map(([id, refs]) => [id, refs.map((ref) => ref.id)])).toEqual([["atlas", ["birds"]]]);
	expect(await openRequests(repository, "fr", [])).toEqual({});
});

it("knows which projects say where to contribute", () => {
	expect([card("a", {}, "Relire les fiches"), card("b")].map(saysWhere)).toEqual([true, false]);
});
