import { afterEach, expect, it, vi } from "vitest";
import { resolveTags, suggestTags } from "../../app/lib/wikidata.server";
import { tagPath } from "../../app/lib/domain/tags";

afterEach(() => { vi.unstubAllGlobals(); });

it("merges search hits across languages, keeps distinct entities and validates Wikipedia links", async () => {
	const france = {
		id: "Q142", labels: { en: { value: "France" }, fr: { value: "France" } },
		aliases: { fr: [{ value: "République française" }] }, descriptions: { fr: { value: "pays" } },
		sitelinks: { frwiki: { title: "France" } },
	};
	const languages: string[] = [];
	vi.stubGlobal("fetch", async (url: string) => {
		const query = new URL(url).searchParams;
		if (query.get("action") === "wbsearchentities") {
			languages.push(query.get("language") ?? "");
			return Response.json({ search: [{ id: "Q142" }, { id: "Q1" }, { id: "Q2" }] });
		}
		return Response.json({ entities: {
			Q142: france, Q1: { ...france, id: "Q1", sitelinks: {} },
			Q2: { ...france, id: "Q2", descriptions: [], aliases: [] },
		} });
	});
	const tags = await suggestTags("france", "fr");
	expect(languages.toSorted()).toEqual(["en", "fr"]);
	expect(tags.map(tag => tag.id)).toEqual(["Q142", "Q2"]);
	expect(tags[0]).toMatchObject({ name: "France", aliases: ["République française"], description: "pays" });
	expect(await resolveTags(["Q1"])).toBeNull();
	expect(await resolveTags(["Q142"])).toEqual([{ id: "Q142", name: "France", fr: "France", aliases: ["République française"] }]);
});

it("keeps existing labels editable offline and fails closed for unknown entities", async () => {
	const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error("offline"));
	vi.stubGlobal("fetch", fetch);
	const saved = [{ id: "Q142", name: "France", fr: "France" }];
	expect(await resolveTags(["Q142", "Q90"], saved)).toEqual(saved);
	expect(fetch).not.toHaveBeenCalled();
	expect(await resolveTags(["Q142"])).toBeNull();
	expect(tagPath("fr", saved[0]!)).toBe("/fr/tags/france-Q142");
});
