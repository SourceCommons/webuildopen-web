import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { ItemCard } from "~/lib/domain/types";
import { textVersion } from "~/lib/http/text-version";
import { isBareProfile, itemJsonLd } from "~/lib/views/item-page";
import { announce, INDEX_NOW_KEY } from "../../workers/index-now";

const origin = "https://site.example";
const item = (values: Partial<ItemCard>, fields = {}): ItemCard => ({
	id: "one", type: "project", isMissing: false, url: null, license: null, spaces: [], createdBy: "ruth", createdAt: "2026-12-01T10:00:00Z",
	neededBy: 0, usedBy: 0, users: 0, slugs: { fr: "atlas", en: "pocket-atlas" },
	text: { lang: "fr", original: { title: "Atlas", summary: "Lit les [[Cartes]].", body: "", already: "", todo: "", ...fields }, translations: {} },
	...values,
});

describe("what search engines read of a page", () => {
	it("a request is a post, with who wrote it and what people answered", () => {
		expect(itemJsonLd("fr", item({ isMissing: true, type: "data" }, { todo: "Relire" }), {
			origin, author: { name: "Ruth", href: "/fr/ruth" }, messages: [{ name: "Émile", href: null, at: "2026-12-02T10:00:00Z", text: "J’ai [[Atlas]]." }],
		})).toMatchObject({
			"@type": "DiscussionForumPosting", headline: "Atlas", text: "Lit les Cartes.\n\nRelire", url: `${origin}/fr/atlas`,
			author: { "@type": "Person", name: "Ruth", url: `${origin}/fr/ruth` }, datePublished: "2026-12-01T10:00:00Z",
			interactionStatistic: { userInteractionCount: 1 }, comment: [{ "@type": "Comment", text: "J’ai Atlas.", author: { name: "Émile" } }],
		});
		// The page names nobody: neither does what search engines read.
		expect(itemJsonLd("fr", item({ isMissing: true, type: "code" }), { origin })).toMatchObject({ "@type": "WebPage", name: "Atlas" });
	});

	it("a project is code only when its address is a repository", () => {
		const of = (url: string) => itemJsonLd("fr", item({ url }), { origin, maintainers: [{ name: "Ruth", href: "/fr/ruth" }] });
		expect(of("https://github.com/ruth/atlas")).toMatchObject({
			"@type": "SoftwareSourceCode", codeRepository: "https://github.com/ruth/atlas", maintainer: [{ name: "Ruth" }],
		});
		expect(of("https://atlas.example")).toMatchObject({ "@type": "Project", sameAs: "https://atlas.example", member: [{ name: "Ruth" }] });
	});

	it("a review names the organisation only when the person agreed", () => {
		const review = { name: "Ruth", href: null, at: "2026-12-02T10:00:00Z", text: "Utile." };
		const of = (domain: string | null) => JSON.stringify(itemJsonLd("fr", item({ type: "code" }), { origin, reviews: [{ ...review, domain }] }));
		expect(of("ville.example")).toContain('"affiliation":{"@type":"Organization","name":"ville.example","url":"https://ville.example"}');
		expect(of(null)).toContain('"reviewBody":"Utile."');
		expect(of(null)).not.toContain("affiliation");
	});

	it("a profile without a word or a page is bare", () => {
		const empty = item({ type: "person" }, { summary: "" });
		expect(isBareProfile(empty, 0)).toBe(true);
		expect(isBareProfile(empty, 1)).toBe(false);
		expect(isBareProfile(item({ type: "person" }), 0)).toBe(false);
		expect(isBareProfile(item({}, { summary: "" }), 0)).toBe(false);
	});
});

it("an assistant that prefers Markdown gets the text of the same page", () => {
	const of = (path: string, accept = "text/markdown, text/html, */*") => textVersion(new Request(origin + path, { headers: { Accept: accept } }));
	for (const [path, text] of [
		["/", "/llms.txt"], ["/en", "/llms.txt"], ["/fr/", "/llms.txt?lang=fr"], ["/fr/atlas", "/fr/atlas.md"],
		["/fr/recherche?q=carte", "/fr/recherche.md?q=carte"], ["/cartes?lang=fr", "/cartes.md?lang=fr"],
	] as const) expect(of(path), path).toBe(origin + text);
	for (const path of ["/fr/projets", "/fr/connexion", "/en/missing", "/fr/atlas/modifier", "/fr/atlas.md", "/sitemap.xml", "/admin"]) {
		expect(of(path), path).toBeNull();
	}
	expect(of("/fr/atlas", "text/html,application/xhtml+xml,*/*;q=0.8")).toBeNull();
	expect(of("/fr/atlas", "text/html, text/markdown;q=0.5")).toBeNull();
});

describe("telling search engines that a page changed", () => {
	const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 202 }));
	const said = (type: ItemCard["type"], from: string, to: string, status = 303) => {
		send.mockClear();
		return announce(
			{ findItem: async (_, slug) => (slug === "atlas" ? { item: item({ type }) } : null) },
			new Request(origin + from, { method: "POST" }), new Response(null, { status, headers: { Location: to } }), origin, send,
		).then(() => send.mock.calls.length);
	};

	it("gives the page in both languages, and proves where it comes from", async () => {
		expect(await said("project", "/fr/ajouter", "/fr/atlas#reviews")).toBe(1);
		const [address, options] = send.mock.calls[0] ?? [];
		expect(address).toBe("https://api.indexnow.org/indexnow");
		expect(JSON.parse(String(options?.body))).toEqual({ host: "site.example", key: INDEX_NOW_KEY, urlList: [`${origin}/fr/atlas`, `${origin}/en/pocket-atlas`] });
		expect(readFileSync(`public/${INDEX_NOW_KEY}.txt`, "utf8")).toBe(INDEX_NOW_KEY);
	});

	it("says nothing of a profile, a private page, a refused form or a reaction", async () => {
		expect(await said("person", "/fr/atlas/modifier", "/fr/atlas")).toBe(0);
		expect(await said("project", "/fr/nouveautes/messages", "/fr/nouveautes/messages?with=ruth")).toBe(0);
		expect(await said("project", "/fr/ajouter", "/fr/connexion?next=%2Ffr%2Fatlas")).toBe(0);
		expect(await said("project", "/fr/atlas", "/fr/atlas", 400)).toBe(0);
		expect(await said("project", "/actions/react", "/fr/atlas")).toBe(0);
		expect(await said("project", "/fr/atlas/modifier", "/fr")).toBe(0);
		expect(await said("project", "/fr/ajouter", "/fr/inconnu")).toBe(0);
	});
});
