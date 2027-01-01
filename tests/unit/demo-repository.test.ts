import { beforeEach, describe, expect, it } from "vitest";
import { ITEMS, LINKS, MESSAGES } from "~/content/demo/data";
import { DEMO_LIMITS } from "~/lib/domain/limits";
import type { ItemFields } from "~/lib/domain/types";
import { createDemoRepository } from "~/lib/repository/demo";
import type { NewItem, Repository } from "~/lib/repository/types";
import { Session } from "~/lib/session/session";
import { demoTranslator } from "~/lib/translator/demo";
import { findLookAlikes } from "~/lib/views/addition";

let session: Session;
let repository: Repository;

async function signInAs(user: "emile" | "ruth") {
	await session.setDemo({ ...session.demo, user });
	repository = createDemoRepository(session, demoTranslator);
}

beforeEach(async () => {
	session = await Session.open(new Request("https://site.example/fr"), "a".repeat(40));
	repository = createDemoRepository(session, demoTranslator);
});

const newItem = (item: Partial<NewItem>): NewItem => ({
	type: "project", isMissing: false, lang: "fr", title: "Essai", summary: "Un essai.", url: null,
	license: null, spaces: [], ...item,
});

async function find(slug: string, lang: "fr" | "en" = "fr") {
	const found = await repository.findItem(lang, slug);
	if (!found || !("item" in found)) throw new Error(`No item at ${slug}`);
	return found.item;
}

describe("demonstration data", () => {
	it("keeps the unread count until each incoming message has been opened", async () => {
		await signInAs("ruth");
		await repository.sendPrivate("emile", "fr", "Bonjour");
		await repository.sendPrivate("emile", "en", "See you tomorrow");
		expect(await repository.unreadBySender()).toEqual({});
		await signInAs("emile");
		expect(await repository.unreadBySender()).toEqual({ ruth: 2 });
		const [latest] = await repository.privateMessages("ruth", 0, 1);
		await repository.markMessagesRead([latest!.id]);
		expect(await repository.unreadBySender()).toEqual({ ruth: 1 });
		await signInAs("ruth");
		const [older] = await repository.privateMessages("emile", 1, 1);
		await repository.deletePrivate("emile", older!.id);
		await signInAs("emile");
		expect(await repository.unreadBySender()).toEqual({});
	});

	it("is exactly what was asked for, the most needed first, then the newest", async () => {
		const titles = async (filter: Parameters<Repository["listItems"]>[0]) =>
			(await repository.listItems(filter)).map((item) => item.text.translations.fr?.fields.title ?? item.text.original.title);
		expect(await titles({ stage: "request" })).toEqual([
			"Anciens noms de lieux datés", "Registres anciens transcrits", "Raccord entre tuiles de relief",
		]);
		expect(await titles({ stage: "build" })).toEqual(["Carte commune des paroisses"]);
		expect(await titles({ types: ["project"] })).toEqual(["Petit Relief", "Vieux papiers", "Racines"]);
		expect(await titles({ missing: false, types: ["code", "data", "api", "model"] })).toEqual([
			"Contours des paroisses", "Lecteur d’arbres", "Lecteur d’actes",
		]);
		expect(await titles({ types: ["standard"] })).toEqual(["GeoJSON", "GEDCOM"]);
	});

	it("is translated in full, and every invented address is on example.org", async () => {
		for (const item of await repository.listItems({})) {
			expect(Object.keys(item.text.translations).length, item.id).toBeGreaterThan(0);
		}
		const invented = ITEMS.filter((item) => item.url && item.type !== "standard");
		expect(invented.map((item) => new URL(item.url ?? "").hostname)).toEqual(invented.map(() => "example.org"));
		for (const message of await repository.messagesOf("transcribed-registers")) {
			expect(Object.keys(message.text.translations)).toHaveLength(1);
		}
		expect(MESSAGES).toHaveLength(2);
	});

	it("counts projects from the links", async () => {
		const count = async (id: string) => {
			const item = (await repository.getItems([id])).get(id);
			return [item?.neededBy, item?.usedBy];
		};
		expect(await count("transcribed-registers")).toEqual([2, 0]);
		expect(await count("dated-place-names")).toEqual([3, 0]);
		expect(await count("relief-tile-join")).toEqual([1, 0]);
		expect(await count("tree-reader")).toEqual([0, 2]);
		expect(await count("record-reader")).toEqual([0, 1]);
		expect(new Set(LINKS.flatMap((link) => [link.from, link.to])).size).toBeLessThanOrEqual(ITEMS.length);
	});
});

describe("search", () => {
	it("ignores accents and mixes missing pieces with the rest", async () => {
		const found = await repository.searchItems("genealogie");
		expect(found.map((item) => item.id)).toContain("tree-reader");
		const ids = (await repository.searchItems("ancien")).map((item) => item.id);
		expect(ids).toContain("transcribed-registers");
		expect(ids).toContain("parish-boundaries");
	});

	it("finds an item from its address", async () => {
		const found = await repository.searchItems("https://example.org/racines/");
		expect(found.map((item) => item.id)).toEqual(["racines"]);
	});

	it("finds what may be the same thing", async () => {
		const found = await repository.similarItems("transcribed registers", { missing: true });
		expect(found[0]?.id).toBe("transcribed-registers");
		expect(await repository.similarItems("moteur physique", {})).toEqual([]);
	});
});

describe("adding", () => {
	it("checks the name in each language and always keeps a matching address", async () => {
		const check = async (title: string, url: string | null = null) =>
			(await findLookAlikes(repository, "fr", { kind: "project", title, url })).projects.map(page => page.id);
		expect(await check("Petit train")).toEqual([]);
		expect(await check("Transcribed old registers")).toContain("transcribed-registers");
		expect(await check("Petit train", "https://example.org/racines/")).toEqual(["racines"]);
	});

	it("needs an account", async () => {
		await expect(repository.publish({ item: newItem({}), maintain: true })).rejects.toThrow("error.signed_out");
		await expect(repository.addMessage("racines", { lang: "fr", text: "x" })).rejects.toThrow("error.signed_out");
	});

	it("lets a new project need a piece that is already listed", async () => {
		await signInAs("emile");
		const project = await repository.publish({ item: newItem({ title: "Herbier" }), maintain: true });
		expect(project.slugs).toEqual({ fr: "herbier", en: "herbier" });
		await repository.addLink({ from: project.id, verb: "needs", to: "relief-tile-join", origin: "declared" });
		expect((await find("raccord-entre-tuiles-de-relief")).neededBy).toBe(2);
		expect((await repository.maintainedItems()).map((item) => item.id)).toContain(project.id);
	});

	it("creates a missing piece for a project, and only for one's own", async () => {
		await signInAs("ruth");
		const item = newItem({ title: "Clé des feuilles", type: "data", isMissing: true });
		await expect(repository.publish({ item, maintain: false, forProject: "racines" })).rejects.toThrow("error.link.not_yours");
		await repository.publish({ item, maintain: false, forProject: "vieux-papiers" });
		expect(await find("cle-des-feuilles")).toMatchObject({ isMissing: true, neededBy: 1 });
	});

	it("stops after three additions and five messages", async () => {
		await signInAs("ruth");
		for (let index = 0; index < DEMO_LIMITS.additions; index++) {
			await repository.publish({ item: newItem({ title: `Essai ${index}` }), maintain: true });
		}
		await expect(repository.publish({ item: newItem({}), maintain: true })).rejects.toThrow("error.demo.additions");
		for (let index = 0; index < DEMO_LIMITS.messages; index++) {
			await repository.addMessage("racines", { lang: "en", text: "Hello" });
		}
		await expect(repository.addMessage("racines", { lang: "en", text: "x" })).rejects.toThrow("error.demo.messages");
	});

	it("holds three full additions and five full messages in one cookie", async () => {
		await signInAs("ruth");
		const words = (
			"Nous avons relu une centaine de pages de registres paroissiaux cet hiver, avec deux voisins et une " +
			"archiviste. Les noms de lieux changent souvent, parfois dans la même famille : Kerlann devient Querlan, " +
			"puis Kerlan vers 1780. Il faudrait garder chaque graphie, sa date et la page d’où elle vient, " +
			"sans quoi personne ne pourra vérifier. Je peux envoyer un premier lot dès lundi, au format GeoJSON."
		).split(" ");
		const text = (length: number, seed: number) =>
			Array.from({ length: 80 }, (_, index) => words[(index * (2 * seed + 3) + seed) % words.length]).join(" ").slice(0, length);
		for (let index = 1; index <= DEMO_LIMITS.additions; index++) {
			const item = (seed: number) => newItem({
				title: text(DEMO_LIMITS.title, seed), summary: text(DEMO_LIMITS.summary, seed + 5),
				url: `https://github.com/quelqu-un/projet-${seed}`, license: "CC BY 4.0", spaces: ["genealogy", "maps"],
			});
			await repository.publish({ item: item(index), maintain: true });
		}
		for (let index = 1; index <= DEMO_LIMITS.messages; index++) {
			await repository.addMessage("racines", { lang: "fr", text: text(DEMO_LIMITS.message, index + 20) });
		}
		expect((await session.commit())?.length).toBeLessThan(4096);
	});

	it("shows a new text in its original language, never a made-up translation", async () => {
		await signInAs("ruth");
		await repository.addMessage("relief-tile-join", { lang: "en", text: "We need this too." });
		const [message] = await repository.messagesOf("relief-tile-join");
		expect(message?.text).toMatchObject({ lang: "en", original: { text: "We need this too." }, translations: {} });
	});
});

describe("links", () => {
	it("only let people speak for their own projects", async () => {
		await signInAs("ruth");
		const link = { verb: "needs", to: "relief-tile-join", origin: "declared" } as const;
		await expect(repository.addLink({ from: "racines", ...link })).rejects.toThrow("error.link.not_yours");
		await repository.addLink({ from: "vieux-papiers", ...link });
		await expect(repository.addLink({ from: "vieux-papiers", ...link })).rejects.toThrow("error.link.duplicate");
	});

	it("do not let someone take over a page that is looked after", async () => {
		await signInAs("ruth");
		await expect(repository.claim("racines")).rejects.toThrow("error.link.has_maintainer");
		await expect(
			repository.addLink({ from: "relief-tile-join", verb: "maintained_by", to: "emile", origin: "declared" }),
		).rejects.toThrow("error.link.only_yourself");
		await expect(repository.claim("relief-tile-join")).rejects.toThrow("error.link.has_maintainer");
		await signInAs("emile");
		await repository.claim("relief-tile-join");
	});
});

describe("a missing piece once built", () => {
	const built = { url: "https://example.org/registres", type: "data", license: "CC BY 4.0" } as const;

	it("keeps its address, and turns needs into uses only when confirmed", async () => {
		await signInAs("ruth");
		await expect(repository.markBuilt("transcribed-registers", built)).rejects.toThrow("error.built.not_yours");
		await signInAs("emile");
		await repository.markBuilt("transcribed-registers", built);
		await signInAs("ruth");
		expect(await find("registres-anciens-transcrits")).toMatchObject({
			isMissing: false, url: built.url, neededBy: 2, usedBy: 0,
		});
		await expect(repository.confirmUse("racines", "transcribed-registers")).rejects.toThrow("error.link.not_yours");
		await repository.confirmUse("vieux-papiers", "transcribed-registers");
		expect(await find("registres-anciens-transcrits")).toMatchObject({ neededBy: 1, usedBy: 1 });
		const links = await repository.linksOf(["transcribed-registers"]);
		expect(links.find((link) => link.from === "vieux-papiers")).toMatchObject({ verb: "uses", origin: "confirmed" });
	});

	it("can no longer be declared as needed", async () => {
		await signInAs("emile");
		await repository.markBuilt("relief-tile-join", { ...built, type: "code" });
		await signInAs("ruth");
		await expect(
			repository.addLink({ from: "vieux-papiers", verb: "needs", to: "relief-tile-join", origin: "declared" }),
		).rejects.toThrow("error.link.needs");
	});
});

describe("taking something back", () => {
	it("removes a link for its author or who looks after the page", async () => {
		await signInAs("ruth");
		const mine = async () => (await repository.linksOf(["vieux-papiers"])).filter((link) => link.from === "vieux-papiers");
		const needed = (await mine()).find((link) => link.verb === "needs")?.id ?? "";
		const keeper = (await mine()).find((link) => link.verb === "maintained_by")?.id ?? "";
		const notMine = (await repository.linksOf(["racines"])).find((link) => link.from === "racines" && link.verb === "needs")?.id ?? "";
		await expect(repository.removeLink(notMine, "needs")).rejects.toThrow("error.link.gone");
		// Confirmed as used since the page was opened: it stays.
		await expect(repository.removeLink(needed, "uses")).rejects.toThrow("error.link.gone");
		await repository.removeLink(needed, "needs");
		expect((await mine()).some((link) => link.id === needed)).toBe(false);
		await expect(repository.removeLink(keeper, "maintained_by")).rejects.toThrow("error.link.gone");
	});

	it("deletes one's own message only", async () => {
		await signInAs("emile");
		const theirs = await repository.addMessage("relief-tile-join", { lang: "fr", text: "Bonne idée." });
		await signInAs("ruth");
		const id = await repository.addMessage("relief-tile-join", { lang: "fr", text: "Trop vite." });
		await expect(repository.deleteMessage(theirs)).rejects.toThrow("error.message.unknown");
		await repository.deleteMessage(id);
		expect((await repository.messagesOf("relief-tile-join")).some((message) => message.id === id)).toBe(false);
	});
});

describe("editing", () => {
	const fieldsOf = async (slug: string): Promise<ItemFields> => (await find(slug)).text.original;

	it("moves the address and keeps the former one", async () => {
		await signInAs("emile");
		const fields = await fieldsOf("lecteur-d-arbres");
		await repository.editText("tree-reader", "fr", { ...fields, title: "Lecteur de familles" });
		expect(await repository.findItem("fr", "lecteur-d-arbres")).toEqual({ movedTo: "lecteur-de-familles" });
		expect((await find("tree-reader", "en")).id).toBe("tree-reader");
	});

	it("keeps the original when a translation is improved, and records both versions", async () => {
		await signInAs("emile");
		const item = await find("registres-anciens-transcrits");
		const english = item.text.translations.en?.fields;
		if (!english) throw new Error("No translation");
		await repository.editText(item.id, "en", { ...english, summary: "To teach machines old handwriting." });
		const after = await find("registres-anciens-transcrits");
		expect(after.text.original).toEqual(item.text.original);
		expect(after.text.translations.en).toMatchObject({ provenance: "reviewed" });
		const [last] = await repository.historyOf(item.id);
		expect(last).toMatchObject({ kind: "text_edited", by: "emile", lang: "en" });
		expect(last?.before?.summary).toBe(english.summary);
	});

	it("reserves a page to the people who look after it, and leaves the others open", async () => {
		await signInAs("ruth");
		const fields = { ...(await fieldsOf("racines")), summary: "Autre chose." };
		await expect(repository.editText("racines", "fr", fields)).rejects.toThrow("error.edit.not_yours");
		const page = (await find("emile")).id;
		await expect(repository.editText(page, "fr", { ...(await fieldsOf("emile")), summary: "Autre." })).rejects.toThrow("error.edit.not_yours");
		await repository.editText("tree-reader", "fr", { ...(await fieldsOf("lecteur-d-arbres")), summary: "Autre chose." });
	});

	it("refuses an edit that changes nothing", async () => {
		await signInAs("emile");
		await expect(repository.editText("racines", "fr", await fieldsOf("racines"))).rejects.toThrow("error.edit.nothing");
	});

	it("reserves the external address to the people who look after the page", async () => {
		await signInAs("ruth");
		const address = { url: "https://example.org/autre", license: null };
		await expect(repository.editAddress("racines", address)).rejects.toThrow("error.edit.not_yours");
		await repository.editAddress("vieux-papiers", address);
		expect((await find("vieux-papiers")).url).toBe(address.url);
	});
});

describe("news and deleting", () => {
	it("tells what others did, until it is read", async () => {
		expect(await repository.unreadNews()).toBe(0);
		await signInAs("emile");
		const news = await repository.news(50);
		expect(news.length).toBeGreaterThan(0);
		expect(news.every((one) => one.by !== "emile" && one.kind !== "created")).toBe(true);
		expect(await repository.unreadNews()).toBe(news.length);
		await repository.markNewsRead();
		expect(await repository.unreadNews()).toBe(0);
	});

	it("only deletes one's own page, and never a request others count on", async () => {
		await signInAs("ruth");
		await expect(repository.deleteItem("ruth")).rejects.toThrow("error.edit.not_yours");
		await expect(repository.deleteItem((await find("racines")).id)).rejects.toThrow("error.edit.not_yours");
		const mine = await repository.publish({ item: newItem({}), maintain: true });
		await repository.addMessage(mine.id, { lang: "fr", text: "Bonjour" });
		await repository.deleteItem(mine.id);
		expect(await repository.findItem("fr", "essai")).toBeNull();
		expect((await repository.recentChanges(100)).some((one) => one.itemId === mine.id)).toBe(false);
		const request = await repository.publish({ item: newItem({ type: "data", isMissing: true, title: "Seul" }), maintain: false });
		await signInAs("emile");
		await repository.addLink({ from: (await find("racines")).id, verb: "needs", to: request.id, origin: "declared" });
		await signInAs("ruth");
		await expect(repository.deleteItem(request.id)).rejects.toThrow("error.delete.needed");
	});
});
