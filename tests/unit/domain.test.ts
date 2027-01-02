import { describe, expect, it } from "vitest";
import { DomainError } from "~/lib/domain/errors";
import { checkLink, suggestVerbs, verbAllowed } from "~/lib/domain/links";
import { resemblance } from "~/lib/domain/search";
import { freeSlug } from "~/lib/domain/slugs";
import { guessLang, nameFromPhrase, shorten, slugify, toSentence, wholeSentences } from "~/lib/domain/text";
import type { ItemType, Verb } from "~/lib/domain/types";
import { completeUrl, parseHttpsUrl, parsePastedUrl, urlKey } from "~/lib/domain/urls";
import { RESERVED_SLUGS, itemPath, itemSlug } from "~/lib/i18n/paths";

const shape = (type: ItemType, isMissing = false, id = `${type}-${isMissing}`) => ({ id, type, isMissing });
const refusal = (run: () => unknown) => {
	try {
		run();
	} catch (error) {
		if (error instanceof DomainError) return error.key;
		throw error;
	}
	return null;
};

it("shortens between two words, or keeps whole sentences", () => {
	const text = "Un jeu pour les amoureux des cartes. Libre et ouvert. Construis avec Three.js, seul ou à plusieurs.";
	expect(shorten(text, 200)).toBe(text);
	expect(shorten("Un seul mot après l’autre, sans fin ni point", 30)).toBe("Un seul mot après l’autre…");
	expect(wholeSentences(text, 80)).toBe("Un jeu pour les amoureux des cartes. Libre et ouvert.");
	expect(wholeSentences("Un jeu libre. Construis avec tes voisins une ville entière sur un terrain réel", 60)).toBeNull();
	expect(wholeSentences("Un outil pour aider le voisinage et M. Dupont à lire les cartes", 50)).toBeNull();
});

it("keeps the pages of a project named Communities separate from the directory", () => {
	expect(itemPath("en", "communities")).toBe("/en/~communities");
	expect(itemPath("fr", "communautes", "edit")).toBe("/fr/~communautes/modifier");
	expect(itemSlug("en", "~communities")).toBe("communities");
	expect(itemSlug("fr", "~communautes")).toBe("communautes");
	expect(itemPath("en", "maps")).toBe("/en/maps");
});

describe("the language of a description", () => {
	it("is guessed from its small words, or left alone", () => {
		expect(guessLang("A small tool to read the letters of your family")).toBe("en");
		expect(guessLang("Un petit outil pour lire les lettres de sa famille")).toBe("fr");
		expect(guessLang("Transforme l’export de votre arbre généalogique en atlas illustré de vos ancêtres.")).toBe("fr");
		expect(guessLang("Thanks for the map! https://example.org/la/carte/de/mon/projet")).toBe("en");
		expect(guessLang("Merci !")).toBe("fr");
		expect(guessLang("On se voit ?")).toBe("fr");
		expect(guessLang("On en parle ?")).toBe("fr");
		expect(guessLang("Me contacter")).toBe("fr");
		expect(guessLang("À bientôt !")).toBe("fr");
		expect(guessLang("Nice work!")).toBe("en");
		expect(guessLang("AI assistant")).toBeNull();
		expect(guessLang("GEDCOM parser")).toBeNull();
		expect(guessLang("")).toBeNull();
	});
});

describe("links", () => {
	const project = shape("project");
	const free = { exists: false, maintainsFrom: true, mayEditFrom: true };

	it.each<[Verb, ItemType, boolean, boolean]>([
		["needs", "data", true, true],
		["needs", "data", false, false],
		["uses", "data", false, true],
		["uses", "data", true, false],
		["follows", "standard", false, true],
		["follows", "code", false, false],
		["maintained_by", "person", false, true],
		["maintained_by", "organization", false, true],
		["maintained_by", "project", false, false],
	])("a project %s %s (missing: %s) is %s", (verb, type, isMissing, allowed) => {
		expect(verbAllowed(project, verb, shape(type, isMissing, "other"))).toBe(allowed);
	});

	it("explains each refusal", () => {
		expect(refusal(() => checkLink(project, "uses", project, free))).toBe("error.link.self");
		expect(refusal(() => checkLink(project, "needs", shape("data"), free))).toBe("error.link.needs");
		expect(refusal(() => checkLink(project, "follows", shape("data"), free))).toBe("error.link.follows");
		expect(refusal(() => checkLink(project, "maintained_by", shape("data"), free))).toBe("error.link.maintained_by");
		const missing = shape("data", true);
		expect(refusal(() => checkLink(project, "needs", missing, { ...free, exists: true }))).toBe("error.link.duplicate");
		expect(refusal(() => checkLink(project, "needs", missing, { ...free, maintainsFrom: false }))).toBe("error.link.not_yours");
		expect(refusal(() => checkLink(project, "part_of", missing, { ...free, mayEditFrom: false }))).toBe("error.link.not_yours");
		expect(refusal(() => checkLink(project, "needs", missing, free))).toBeNull();
	});

	it("proposes the likeliest verb first, from both types", () => {
		expect(suggestVerbs(project, shape("data", true))).toEqual([{ verb: "needs", direction: "out" }, { verb: "solves", direction: "out" }]);
		expect(suggestVerbs(shape("data", true), shape("code", true))).toEqual([]);
		expect(suggestVerbs(shape("data", true), shape("code"))).toEqual([{ verb: "solves", direction: "in" }]);
		expect(suggestVerbs(project, shape("code"))[0]).toEqual({ verb: "uses", direction: "out" });
		expect(suggestVerbs(project, shape("project", false, "other"))[0]).toEqual({ verb: "uses", direction: "out" });
		expect(suggestVerbs({ ...project, offers: ["data"] }, shape("project", false, "other"))[0]).toEqual({ verb: "uses", direction: "in" });
		expect(suggestVerbs(shape("code"), shape("standard"))[0]).toEqual({ verb: "follows", direction: "out" });
		expect(suggestVerbs(shape("data", true), project)[0]).toEqual({ verb: "needs", direction: "in" });
		expect(suggestVerbs(shape("person"), project)[0]).toEqual({ verb: "maintained_by", direction: "in" });
	});
});

describe("addresses of items", () => {
	it("are readable", () => {
		expect(slugify("Lecteur d’arbres")).toBe("lecteur-d-arbres");
		expect(slugify("Œuvres  &  Étés !")).toBe("oeuvres-etes");
	});

	it("never take a reserved word, nor one already taken", () => {
		for (const word of ["Manques", "Missing", "Ajouter", "Search", "fr", "À propos", "Historique", "auth"]) {
			expect(RESERVED_SLUGS.has(freeSlug(word, () => false)), word).toBe(false);
		}
		expect(freeSlug("Racines", (slug) => slug === "racines")).toBe("racines-2");
		expect(refusal(() => freeSlug("!!!", () => false))).toBe("error.title.unreadable");
	});
});

describe("texts typed in the sentence", () => {
	it("become names and sentences", () => {
		expect(nameFromPhrase("un lecteur d’arbres", "fr")).toBe("Lecteur d’arbres");
		expect(nameFromPhrase("de l’audio transcrit", "fr")).toBe("Audio transcrit");
		expect(nameFromPhrase("a tree reader", "en")).toBe("Tree reader");
		expect(nameFromPhrase("ein Leser", "de")).toBe("Ein Leser");
		expect(toSentence("lire des actes", 160)).toBe("Lire des actes.");
		expect(toSentence("lire des actes !", 160)).toBe("Lire des actes !");
		expect(toSentence("", 160)).toBe("");
	});

	it("are compared by meaning, whatever the accents and plurals", () => {
		const fields = { title: "Anciens noms de lieux datés", summary: "", body: "", already: "", todo: "" };
		expect(resemblance("ancien nom de lieu", fields)).toBeGreaterThan(0.45);
		expect(resemblance("LIEUX DATES", fields)).toBeGreaterThan(0.45);
		expect(resemblance("moteur de rendu", fields)).toBeLessThan(0.45);
	});
});

describe("external addresses", () => {
	it("are https only", () => {
		expect(parseHttpsUrl("https://example.org/a")).toBe("https://example.org/a");
		for (const bad of [
			"http://example.org", "javascript:alert(1)", "data:text/html,x", "//example.org",
			"https://user:pass@example.org", "https://localhost", "ftp://example.org", "pas une adresse",
		]) {
			expect(parseHttpsUrl(bad), bad).toBeNull();
		}
	});

	it("are recognised as people paste them", () => {
		expect(["example.org", " http://example.org/a ", "https://example.org", "mon outil", "javascript:alert(1)"].map(completeUrl))
			.toEqual(["https://example.org", "https://example.org/a", "https://example.org", "mon outil", "javascript:alert(1)"]);
		expect(["http://example.org:80/a", "example.org:80", "example.org:8443/a", "musée.fr"].map(completeUrl))
			.toEqual(["https://example.org/a", "https://example.org", "https://example.org:8443/a", "https://musée.fr"]);
		expect(parsePastedUrl("github.com/a/b")).toBe("https://github.com/a/b");
		expect(parsePastedUrl("lecteur d’arbres")).toBeNull();
		expect(urlKey("https://www.github.com/A/b.git/")).toBe(urlKey("https://github.com/a/b"));
	});
});
