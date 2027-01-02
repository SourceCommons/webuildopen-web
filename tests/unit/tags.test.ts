import { tagChoices } from "~/lib/views/topics";
import { expect, it } from "vitest";
import { keywordId, matchingTags, shownTags, storedTags, tagDetails, tagPath, tagRefs, topicAt, topicsIn, topicsNamed, TOPICS } from "~/lib/domain/tags";
import { sentTags, tagField } from "~/lib/http/tags";

it("keeps a short list in small letters, where each subject has one place", () => {
	expect(TOPICS.length).toBeLessThanOrEqual(24);
	for (const { name, fr } of TOPICS) expect([name, fr]).toEqual([name.toLowerCase(), fr.toLowerCase()]);
	const ids = TOPICS.flatMap(({ id, covers }) => [id, ...covers]);
	expect(new Set(ids).size).toBe(ids.length);
	expect(new Set(TOPICS.map(topic => tagPath(topic))).size).toBe(TOPICS.length);
});

it("shows the topic that covers what older pages carry", () => {
	// Cartography, geography, history, physics: maps once, then the others.
	expect(tagRefs("fr", ["Q42515", "Q1071", "Q309", "Q413"]).map(({ name }) => name)).toEqual(["cartes", "histoire", "science"]);
	expect(shownTags(["Q999999999"])).toEqual([]);
	expect(storedTags(["Q47307"])).toEqual(["Q47307", "Q667761"]);
	expect(tagDetails(["Q4006"])).toEqual([{ id: "Q4006", name: "maps", fr: "cartes" }]);
	expect(topicAt("video-games")?.fr).toBe("jeux vidéo");
	expect(topicAt("urban-planning-Q69883")?.name).toBe("cities");
	expect(topicAt("dataviz")?.name).toBe("visualization");
	expect(topicAt("nothing")).toBeUndefined();
});

it("finds topics by another word, in both languages", () => {
	expect(matchingTags("urbanisme")).toEqual(["Q515"]);
	expect(matchingTags("Généalogie")).toEqual(["Q47307"]);
	expect(matchingTags("")).toEqual([]);
	expect(topicsIn("La généalogie de Paris, sur des cartes")).toEqual(["Q47307", "Q4006"]);
	expect(topicsIn("a tool", undefined)).toEqual([]);
	for (const text of ["J’ai fait un site", "J'ai un outil", "State-of-the-art parser for a toolkit", "Un menu à la carte", "A building block for learning"]) expect(topicsIn(text)).toEqual([]);
	expect(topicsIn("A deep learning library for 3D scenes")).toEqual(["Q11660", "Q568742"]);
	expect(topicsNamed(["react", "gis", "art", "machine-learning", "toString"])).toEqual(["Q4006", "Q735", "Q11660"]);
	expect(matchingTags("Paris")).toEqual(["Q515"]);
});

it("takes three topics at most, and widens what agents send", () => {
	expect(tagField(true).safeParse("Q4006,Q309").data).toEqual(["Q4006", "Q309"]);
	expect(tagField(true).safeParse("Q4006,Q309,Q735,Q515").success).toBe(false);
	expect(tagField(true).safeParse("Q42515,Q1071,Q90").data).toEqual(["Q4006", "Q515"]);
	expect(tagField(true).safeParse("Q999999999").success).toBe(false);
	expect(tagField(false).safeParse("Q4006").success).toBe(false);
	expect(sentTags.parse(["Q90", "Q472", "Q7889"])).toEqual(["Q515", "Q7889"]);
});

it("keeps a shared spelling for community keywords and matches either name of a bilingual topic", () => {
	expect(keywordId("  Ge\u0301Ne\u0301alogie ")).toBe("Q47307");
	expect(keywordId("GENEALOGY")).toBe("Q47307");
	expect(keywordId("  Îles   Salomon ")).toBe("k:îles salomon");
	expect(tagField(true).parse("k:océan,k:océan,k:地図")).toEqual(["k:océan","k:地図"]);
	expect(tagField(true).safeParse("k:cartes").success).toBe(false);
	expect(tagField(true).safeParse("k:" + "a".repeat(21)).success).toBe(false);
	expect(tagField(false).safeParse("k:game").success).toBe(false);
	expect(topicAt("~océan")?.name).toBe("océan");
	expect(tagRefs("fr", ["k:océan"])).toEqual([{ id: "k:océan", name: "océan", href: "/tags/~oc%C3%A9an" }]);
	expect(tagDetails(["k:地図"])).toEqual([{ id: "k:地図", name: "地図", fr: "地図" }]);
});

it("counts projects once and learns from titles and summaries in both languages", () => {
	const projects = [
		{ id: "a", tags: ["k:marée", "Q4006"], texts: [
			{ title: "Waves", summary: "Ocean coast" }, { title: "Vagues", summary: "Océan plage" },
		] },
		{ id: "b", tags: ["Q4006"], texts: [{ title: "Waves", summary: "Beaches" }] },
	];
	const result = tagChoices(projects, "en");
	expect(result[0]).toMatchObject({ id: "Q4006", count: 2 });
	const tide = result.find(t => t.id === "k:marée");
	expect(tide?.count).toBe(1);
	const terms = Object.fromEntries(tide?.terms ?? []);
	expect(terms.vagu).toBeGreaterThan(terms.ocean ?? Infinity);
	expect(terms.coast).toBe(terms.plag);
	expect(tagChoices(projects, "fr", "a").find(t => t.id === "k:marée")).toMatchObject({ count: 1, terms: [] });
});
