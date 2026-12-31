import { expect, it } from "vitest";
import { searchItems, similarItems, sorted } from "~/lib/domain/search";
import { EMPTY_STATS, type Item, type ItemCard } from "~/lib/domain/types";

it("orders a list by date or by views, and otherwise leaves it as it comes", () => {
	const card = (id: string, createdAt: string, visits: number) => ({ id, createdAt, stats: { ...EMPTY_STATS, visits } }) as ItemCard;
	const items = [card("a", "2026-12-02", 1), card("b", "2026-12-03", 0), card("c", "2026-12-01", 5)];
	const ids = (by: "use" | "date" | "views") => sorted(items, by).map(({ id }) => id).join("");
	expect([ids("use"), ids("date"), ids("views")]).toEqual(["abc", "bac", "cab"]);
});

const page = (id: string, title: string, summary = "") => ({
	id, url: null, text: { lang: "fr", original: { title, summary, body: "", already: "", todo: "" }, translations: {} },
}) as unknown as Item;

it("finds a word typed with one slip, never a shorter or a farther one", () => {
	const items = [page("a", "Carte du relief"), page("b", "Généalogie"), page("c", "Port")];
	const ids = (query: string) => searchItems(items, query).map(({ id }) => id).join("");
	expect([ids("genealogei"), ids("genalogie"), ids("releif"), ids("relieff")]).toEqual(["b", "b", "a", "a"]);
	expect([ids("pont"), ids("rideau"), ids("barte")]).toEqual(["", "", ""]);
	expect(similarItems([page("d", "Lecteur"), page("e", "Adresses 75011")], "Vecteur 75012")).toEqual([]);
});

it("brings the closest pages when a whole sentence matches none", () => {
	const items = [page("a", "Vieux moulins", "Leur histoire."), page("b", "Oiseaux")];
	expect(searchItems(items, "carte des vieux moulins")).toEqual([]);
	expect(similarItems(items, "carte des vieux moulins").map(({ id }) => id)).toEqual(["a"]);
});
