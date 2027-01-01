import { describe, expect, it } from "vitest";
import { spaceRows } from "~/lib/repository/supabase-rows";
import { findSpace, isCommunity, isNameOf, parseSpaces } from "~/lib/domain/spaces";
import { labelColours } from "~/lib/views/present";

const maps = { id: "cartes", slugs: { fr: "cartes", en: "cartes" }, names: { fr: "Cartes", en: "Maps" }, uses: 2, members: 0, efforts: 1 };

describe("spaces", () => {
	it("are read from names between commas, each of them once", () => {
		expect(parseSpaces(" cartes, #Généalogie ,, Cartes;vie  de quartier ")).toEqual(["cartes", "Généalogie", "vie de quartier"]);
		expect(parseSpaces("")).toEqual([]);
	});

	it("refuse what cannot be an address, and more than five", () => {
		for (const text of ["projets", "Communautés", "communities", "spaces", "espaces", "!!!", "photos"]) expect(() => parseSpaces(text), text).toThrow("error.spaces.name_taken");
		expect(() => parseSpaces("a".repeat(41))).toThrow("error.spaces.name_long");
		expect(() => parseSpaces("a,b,c1,d,e,f")).toThrow("error.spaces.many");
	});

	it("become communities with a first request, and are topics until then", () => {
		expect(isCommunity(maps)).toBe(true);
		expect(isCommunity({ ...maps, efforts: 0 })).toBe(false);
	});

	it("keep the colour of their label, different from the one beside", () => {
		const ids = ["architecture", "mobilite", "geography", "maps", "paris", "sofia", "toronto", "vancouver", "3d-printing", "hiking"];
		expect(new Set(labelColours(ids)).size).toBe(10);
		expect(labelColours(["paris"])).toEqual(labelColours(["paris"]));
		expect(Math.max(...labelColours([...ids, "lyon", "montreal"]))).toBeLessThan(10);
	});

	it("are found under any of their names", () => {
		for (const name of ["Cartes", "maps", "CARTES"]) expect(findSpace([maps], name)).toBe(maps);
		expect(findSpace([maps], "carte")).toBeUndefined();
	});

	it("keep the name they were given, whatever a translation says", () => {
		const text = (lang: string, name: string) => ({ lang, slug: "citybuilders", name, summary: lang === "fr" ? "Construire des villes." : null });
		const [space] = spaceRows.parse([{ id: "citybuilders", uses: 1, members: 0, efforts: 0, backdrop: null, texts: [text("en", "CityBuilders"), text("fr", "urbanisme")] }]);
		expect(space?.names).toEqual({ fr: "CityBuilders", en: "CityBuilders" });
		expect(space?.summaries).toEqual({ fr: "Construire des villes." });
		expect(findSpace(space ? [space] : [], "Urbanisme")).toBe(space);
		if (!space) throw new Error("No space");
		expect([isNameOf(space, "citybuilders"), isNameOf(space, "urbanisme")]).toEqual([true, false]);
	});
});
