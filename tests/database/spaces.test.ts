import { beforeAll, describe, expect, it } from "vitest";
import { newItem, openDatabase, type Visitor } from "./database";

type Database = Awaited<ReturnType<typeof openDatabase>>;
let base: Database;
let ruth: { id: string; page: string };
let emile: { id: string; page: string };
let project: string;

const publish = async (who: Visitor, title: string, spaces: string[], lang = "fr") =>
	(await base.as<{ id: string }>(who, "select publish($1::jsonb) as id", [
		JSON.stringify({ item: newItem(title, { spaces, lang }), maintain: true }),
	]))[0]?.id ?? "";
const spacesOf = async (item: string) =>
	(await base.as<{ communities: string[] }>(null, "select communities from item_cards where id = $1", [item]))[0]?.communities;
const setSpaces = (who: Visitor, item: string, names: string[], lang = "fr") =>
	base.as(who, "select set_spaces($1, $2, $3)", [item, names, lang]);

beforeAll(async () => {
	base = await openDatabase();
	[ruth, emile] = [await base.signUp("Ruth"), await base.signUp("Émile")];
	project = await publish(emile.id, "Atlas", ["Cartes", "Généalogie"]);
}, 60_000);

describe("spaces", () => {
	it("exist as soon as someone uses them, at a short address", async () => {
		expect(await spacesOf(project)).toEqual(["cartes", "genealogie"]);
		const cards = await base.as(null, "select id, uses, texts from space_cards where id = 'genealogie'");
		expect(cards).toEqual([{ id: "genealogie", uses: 1, texts: expect.arrayContaining([
			{ lang: "fr", slug: "genealogie", name: "Généalogie", summary: null }, { lang: "en", slug: "genealogie", name: "Généalogie", summary: null },
		]) }]);
	});

	it("show their sentence, that nobody changes from the site", async () => {
		await base.db.query("update community_texts set summary = 'Retrouver ses ancêtres.' where community_id = 'genealogie' and lang = 'fr'");
		const [card] = await base.as<{ texts: { lang: string; summary: string | null }[] }>(null, "select texts from space_cards where id = 'genealogie'");
		expect(card?.texts.map(({ lang, summary }) => [lang, summary]).toSorted()).toEqual([["en", null], ["fr", "Retrouver ses ancêtres."]]);
		await expect(base.as(ruth.id, "update community_texts set summary = 'Autre'")).rejects.toThrow(/permission denied/);
	});

	it("have their name translated, and are found again under it", async () => {
		const claimed: { target: string; source_at: string; fields: { name?: string } }[] = [];
		for (let turn = 0; turn < 5; turn++) {
			const [row] = await base.as<{ job: (typeof claimed)[number] & { kind: string } }>(emile.id, "select claim_translation() as job");
			if (row?.job?.kind === "space") claimed.push(row.job);
		}
		const maps = claimed.find((job) => job.fields.name === "Cartes");
		const saved = await base.as(emile.id, "select save_translation('space', $1, 'en', $2, $3::jsonb) as saved", [
			maps?.target, maps?.source_at, JSON.stringify({ name: "Maps" }),
		]);
		expect(saved).toEqual([{ saved: true }]);
		const other = await publish(ruth.id, "Trail finder", ["maps", "#Maps".slice(1)], "en");
		expect(await spacesOf(other)).toEqual(["cartes"]);
		// Nobody else brings the translation of what Émile named.
		const [refused] = await base.as(ruth.id, "select save_translation('space', $1, 'en', $2, $3::jsonb) as saved", [
			maps?.target, maps?.source_at, JSON.stringify({ name: "Nonsense" }),
		]);
		expect(refused).toEqual({ saved: false });
	});

	it("are chosen by the people who look after the page", async () => {
		await expect(setSpaces(ruth.id, project, ["Pirates"])).rejects.toThrow("error.edit.not_yours");
		await expect(setSpaces(null, project, ["Pirates"])).rejects.toThrow(/permission denied/);
		await setSpaces(emile.id, project, ["Cartes"]);
		expect(await spacesOf(project)).toEqual(["cartes"]);
		// Nobody uses it any more: it is no longer shown.
		expect(await base.as(null, "select id from space_cards where id = 'genealogie'")).toEqual([]);
		await setSpaces(emile.id, project, []);
		expect(await spacesOf(project)).toEqual([]);
	});

	it("refuse a reserved address, an empty name, and too many of them", async () => {
		for (const name of ["Projets", "bois, forêts", "auth", "fr", "login", "!!!", "a".repeat(41), "œ".repeat(21)]) {
			await expect(setSpaces(emile.id, project, [name]), name).rejects.toThrow("error.spaces.name");
		}
		await expect(setSpaces(emile.id, project, ["a1", "a2", "a3", "a4", "a5", "a6"])).rejects.toThrow("error.spaces.many");
	});

	it("keep their first name when a translation would mean something else", async () => {
		const translate = async (name: string, answer: string) => {
			await setSpaces(emile.id, project, [name]);
			for (let turn = 0; turn < 8; turn++) {
				const [row] = await base.as<{ job: { kind: string; target: string; source_at: string; fields: { name?: string } } | null }>(emile.id, "select claim_translation() as job");
				if (row?.job?.kind !== "space" || row.job.fields.name !== name) continue;
				await base.as(emile.id, "select save_translation('space', $1, 'en', $2, $3::jsonb)", [row.job.target, row.job.source_at, JSON.stringify({ name: answer })]);
			}
			const [found] = await base.as<{ name: string; is_pending: boolean }>(null, "select t.name, is_pending from community_texts t join item_communities u using (community_id) where u.item_id = $1 and t.lang = 'en'", [project]);
			return found;
		};
		expect(await translate("Normes", "Standards")).toEqual({ name: "Normes", is_pending: false });
		expect(await translate("Plans", "Maps")).toEqual({ name: "Plans", is_pending: false });
		expect(await translate("Bois", "Wood, forests")).toEqual({ name: "Bois", is_pending: false });
		expect(await translate("Atlas routier", "MAPS!")).toEqual({ name: "Atlas routier", is_pending: false });
		expect(await translate("Oiseaux", "Birds")).toEqual({ name: "Birds", is_pending: false });
	});

	it("follow whoever looks after the page", async () => {
		const open = (await base.as<{ id: string }>(ruth.id, "select publish($1::jsonb) as id", [JSON.stringify({ item: newItem("Relevés"), maintain: false })]))[0]?.id ?? "";
		await setSpaces(ruth.id, open, ["Cartes"]);
		await base.db.query("insert into superadmins(profile_id) values ($1)", [emile.id]);
		await base.as(emile.id, "select claim($1)", [open]);
		await expect(setSpaces(ruth.id, open, [])).rejects.toThrow("error.edit.not_yours");
		await setSpaces(emile.id, open, ["Cartes"]);
		await expect(base.as(emile.id, "insert into item_communities (item_id, community_id) values ($1, 'cartes')", [open])).rejects.toThrow(/permission denied/);
	});

	it("cannot be written directly", async () => {
		await expect(base.as(ruth.id, "insert into communities (id) values ('spam')")).rejects.toThrow(/permission denied/);
		await expect(base.as(ruth.id, "update community_texts set name = 'spam'")).rejects.toThrow(/permission denied/);
	});
});
