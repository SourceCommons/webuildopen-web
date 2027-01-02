import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { newItem, openDatabase, type Visitor } from "./database";

let base: Awaited<ReturnType<typeof openDatabase>>;
type Account = { id: string; page: string };
let author: Account;
let owner: Account;
let helper: Account;
let passer: Account;
let admin: Account;

beforeAll(async () => {
	base = await openDatabase();
	[author, owner, helper, passer, admin] = [
		await base.signUp("Ruth"), await base.signUp("Camille"), await base.signUp("Robin"), await base.signUp("Sacha"), await base.signUp("Émile"),
	];
	await base.db.query("insert into superadmins(profile_id) values ($1)", [admin.id]);
}, 60_000);

/** Nobody publishes this fast: the limits per minute start again with each test. */
beforeEach(async () => {
	for (const table of ["items", "links", "revisions"]) {
		await base.db.exec(`alter table ${table} disable trigger user; update ${table} set created_at = created_at - interval '2 minutes'; alter table ${table} enable trigger user`);
	}
});

async function publish(who: string, title: string, fields: Record<string, unknown> = {}, more: Record<string, unknown> = {}) {
	const [row] = await base.as<{ id: string }>(who, "select publish($1::jsonb) as id",
		[JSON.stringify({ item: newItem(title, fields), maintain: false, ...more })]);
	return row!.id;
}
const request = (title: string, fields = {}, more = {}, who = author.id) => publish(who, title, { type: "data", isMissing: true, ...fields }, more);
const build = (title: string, more = {}) => publish(owner.id, title, { type: "build", goal: "Tout est prêt." }, more);
const link = (who: string, from: string, verb: string, to: string) =>
	base.as(who, "insert into links(from_item, verb, to_item, author) values ($1, $2, $3, $4)", [from, verb, to, who]);
const unlink = (who: string, from: string, verb: string, to: string) =>
	base.as(who, "delete from links where from_item = $1 and verb = $2 and to_item = $3 returning id", [from, verb, to]);
const card = async (item: string, who: Visitor = null) => (await base.as<Record<string, unknown>>(who,
	"select build_id, can_arrange, sections::int, sections_done::int, sections_closed::int, needed_by::int, outcome, solutions, offers from item_cards where id = $1", [item]))[0]!;
const contributor = (page: string, person: Account) =>
	base.db.query("insert into private.team(page, person, role, visible) values ($1, $2, 'contributor', true)", [page, person.id]);
const edit = (who: string, item: string, fields: string) =>
	base.as(who, `update item_texts set ${fields} where item_id = $1 and provenance = 'original' returning item_id`, [item]);
const news = (who: string, item: string) =>
	base.as(who, "select kind, verb from my_news(200) where item_id = $1 or other_item = $1", [item]);

describe("a group build", () => {
	it("gathers several requests, and each one keeps its own goal", async () => {
		const [map, times] = [await request("Carte des quais"), await request("Horaires des trains")];
		const page = await build("Voyager en train", { sections: [map, times] });
		const places = await request("Places libres", { goal: "  Chaque train \n indique ses places. " }, { forBuild: page }, owner.id);
		expect(await card(page)).toMatchObject({ sections: 3, sections_done: 0, build_id: null, can_arrange: false });
		expect(await card(places)).toMatchObject({ build_id: page });
		expect(await base.as(null, "select goal from item_texts where item_id = $1 and provenance = 'original'", [places]))
			.toEqual([{ goal: "Chaque train indique ses places." }]);
		await link(passer.id, await publish(passer.id, "Trajet", {}, { maintain: true }), "needs", map);
		expect(await card(page)).toMatchObject({ needed_by: 1 });
		// The person who wrote the request finds it in their news, and in the history of both pages.
		expect(await news(author.id, map)).toContainEqual({ kind: "linked", verb: "part_of" });
	});

	it("needs a goal, and cannot be a request, an address or a live page", async () => {
		await expect(publish(owner.id, "Sans but", { type: "build" })).rejects.toThrow("error.goal");
		await expect(publish(owner.id, "Manquant", { type: "build", goal: "Fini.", isMissing: true })).rejects.toThrow(/missing_is_a_resource|build_is_a_page/);
		await expect(publish(owner.id, "Adresse", { type: "build", goal: "Fini.", url: "https://example.org" })).rejects.toThrow(/build_is_a_page/);
	});

	it("takes open requests, one group build at a time", async () => {
		const page = await build("Relevés");
		const other = await build("Autres relevés");
		const wanted = await request("Hauteur de la rivière");
		await link(owner.id, wanted, "part_of", page);
		await expect(link(owner.id, wanted, "part_of", other)).rejects.toThrow("error.build.taken");
		await expect(link(passer.id, await request("Pluie"), "part_of", page)).rejects.toThrow("error.build.not_yours");
		// A request that has a team is only added by someone from this team.
		await expect(link(owner.id, await request("Vent", {}, { maintain: true }), "part_of", page)).rejects.toThrow(/row-level security/);
		const closed = await request("Neige");
		await base.as(author.id, "select move_stage($1, 'closed', 'stopped', null)", [closed]);
		await expect(link(owner.id, closed, "part_of", page)).rejects.toThrow("error.stage.closed");
		await expect(link(owner.id, await publish(owner.id, "Atlas"), "part_of", page)).rejects.toThrow("error.link.types");
		// Once the first one is closed, the work can go on elsewhere.
		await base.as(owner.id, "select move_stage($1, 'closed', 'stopped', null)", [page]);
		await link(owner.id, wanted, "part_of", other);
		expect(await card(wanted)).toMatchObject({ build_id: other });
	});

	it("counts a request closed without a solution apart from the solved ones", async () => {
		const [solved, moved, stopped] = [await request("Quais"), await request("Horaires"), await request("Tarifs")];
		const page = await build("Trois gares", { sections: [solved, moved, stopped] });
		expect(await card(page)).toMatchObject({ sections: 3, sections_done: 0, sections_closed: 0 });
		await base.as(author.id, "select move_stage($1, 'closed', 'solved', null)", [solved]);
		await base.as(author.id, "select move_stage($1, 'closed', 'moved', 'https://example.org/ailleurs')", [moved]);
		await base.as(author.id, "select move_stage($1, 'closed', 'stopped', null)", [stopped]);
		expect(await card(page)).toMatchObject({ sections: 3, sections_done: 1, sections_closed: 2 });
	});

	it("lets the author withdraw a request, and its team take it out", async () => {
		const page = await build("Sentiers");
		const [first, second] = [await request("Balises"), await request("Refuges")];
		for (const one of [first, second]) await link(owner.id, one, "part_of", page);
		expect(await unlink(passer.id, first, "part_of", page)).toEqual([]);
		expect(await unlink(author.id, first, "part_of", page)).toHaveLength(1);
		expect(await unlink(owner.id, second, "part_of", page)).toHaveLength(1);
		expect(await card(page)).toMatchObject({ sections: 0 });
	});

	it("opens its sections to contributors, and nothing else", async () => {
		const wanted = await request("Plan du port", { todo: "Relever les quais" });
		const page = await build("Le port", { sections: [wanted] });
		expect(await edit(helper.id, wanted, "summary = 'Changé.'")).toEqual([]);
		await contributor(page, helper);
		expect(await card(wanted, helper.id)).toMatchObject({ can_arrange: true });
		expect(await edit(helper.id, wanted, "summary = 'Changé.', goal = 'Le plan est en ligne.'")).toHaveLength(1);
		expect(await edit(helper.id, page, "summary = 'Changé.'")).toEqual([]);
		await link(helper.id, await request("Marées du port"), "part_of", page);
		await base.as(helper.id, "select move_stage($1, 'closed', 'solved', null)", [wanted]);
		expect(await card(page)).toMatchObject({ sections: 2, sections_done: 1 });
		await base.as(helper.id, "select move_stage($1, 'open', null, null)", [wanted]);
		await expect(base.as(helper.id, "select move_stage($1, 'closed', 'stopped', null)", [wanted])).rejects.toThrow("error.stage.not_yours");
		await expect(base.as(helper.id, "select move_stage($1, 'closed', 'solved', null)", [page])).rejects.toThrow("error.stage.not_yours");
		// In a group build, a request without a team is no longer open to everyone.
		expect(await edit(passer.id, wanted, "summary = 'Moi aussi.'")).toEqual([]);
		expect(await edit(author.id, wanted, "summary = 'Précisé.'")).toHaveLength(1);
		expect(await news(helper.id, wanted)).toContainEqual({ kind: "text_edited", verb: null });
	});

	it("leaves its requests online when it is deleted, and keeps the ones it relies on", async () => {
		const wanted = await request("Signalétique");
		const page = await build("La gare", { sections: [wanted] });
		await expect(base.as(author.id, "select delete_item($1)", [wanted])).rejects.toThrow("error.delete.needed");
		await base.as(owner.id, "select delete_item($1)", [page]);
		expect(await card(wanted)).toMatchObject({ build_id: null });
		await base.as(author.id, "select delete_item($1)", [wanted]);
	});
});

describe("a solution", () => {
	it("is offered in one step by anyone signed in, without a message", async () => {
		const wanted = await request("Liste des ponts");
		const project = await publish(passer.id, "Itinéraires", {}, { maintain: true });
		await link(passer.id, project, "needs", wanted);
		const work = await publish(owner.id, "Ponts ouverts", { type: "data", url: "https://example.org/ponts" }, { maintain: true });
		await link(helper.id, work, "solves", wanted);
		expect(await card(wanted)).toMatchObject({ solutions: [work] });
		await expect(link(helper.id, work, "solves", wanted)).rejects.toThrow(/link_is_unique/);
		expect(await base.as(null, "select id from messages where item_id = $1", [wanted])).toEqual([]);
		for (const who of [author.id, owner.id, passer.id]) expect(await news(who, wanted)).toContainEqual({ kind: "linked", verb: "solves" });
		expect(await base.as(null, "select verb from revisions where other_item = $1 and verb = 'solves'", [wanted])).toHaveLength(1);
		// Nobody relies on a request because they offered something.
		expect(await unlink(passer.id, project, "needs", wanted)).toHaveLength(1);
		await base.as(author.id, "select delete_item($1)", [wanted]);
	});

	it("can be published for a request, and only answers an open one", async () => {
		const wanted = await request("Liste des écluses");
		const work = await publish(owner.id, "Écluses", { type: "data", url: "https://example.org/ecluses" }, { maintain: true, forRequest: wanted });
		expect(await card(wanted)).toMatchObject({ solutions: [work] });
		await expect(link(owner.id, wanted, "solves", await request("Canaux"))).rejects.toThrow("error.solution");
		await expect(link(owner.id, work, "solves", await publish(owner.id, "Canal"))).rejects.toThrow("error.solution");
		await base.as(author.id, "select move_stage($1, 'closed', 'solved', null)", [wanted]);
		await expect(link(owner.id, await publish(owner.id, "Trop tard"), "solves", wanted)).rejects.toThrow("error.stage.closed");
		await expect(base.as(null, "insert into links(from_item, verb, to_item) values ($1, 'solves', $2)", [work, wanted])).rejects.toThrow(/permission denied/);
	});

	it("can be taken out by its team, by who offered it and by who decides for the request", async () => {
		const wanted = await request("Liste des bancs");
		const page = await build("Le parc", { sections: [wanted] });
		await contributor(page, helper);
		for (const who of [helper.id, author.id, owner.id, passer.id]) {
			const work = await publish(passer.id, "Bancs de " + who, { type: "data", url: "https://example.org/" + who }, { maintain: true });
			await link(passer.id, work, "solves", wanted);
			expect(await unlink(who, work, "solves", wanted)).toHaveLength(1);
		}
		const kept = await publish(passer.id, "Bancs", { type: "data", url: "https://example.org/bancs" }, { maintain: true });
		await link(passer.id, kept, "solves", wanted);
		const stranger = await base.signUp("Noa");
		expect(await unlink(stranger.id, kept, "solves", wanted)).toEqual([]);
	});
});

describe("the tasks of a request", () => {
	const texts = (item: string) => base.as<{ lang: string; todo: string; provenance: string }>(null,
		"select lang, todo, provenance from item_texts where item_id = $1 order by lang", [item]);
	const check = (who: Visitor, item: string, place: number, label: string, done: boolean) =>
		base.as(who, "select check_task($1, $2, $3, $4)", [item, place, label, done]);

	it("are ticked in both languages at once, and stay translated", async () => {
		const item = await request("Table des gares", { todo: "- Trouver la source\n\n* [ ] Nettoyer\nPublier" });
		const [row] = await base.as<{ job: { lang: string; source_at: string; fields: Record<string, string> } }>(author.id, "select claim_translation() as job");
		const fields = { ...row!.job.fields, title: "Stations", todo: "- Find the source\n\n- Clean\nPublish" };
		await base.as(author.id, "select save_translation('item', $1, 'en', $2, $3::jsonb)", [item, row!.job.source_at, JSON.stringify(fields)]);
		await check(author.id, item, 2, "Clean", true);
		await check(author.id, item, 3, "Publier", true);
		expect(await texts(item)).toEqual([
			{ lang: "en", todo: "- Find the source\n\n- [x] Clean\n- [x] Publish", provenance: "automatic" },
			{ lang: "fr", todo: "- Trouver la source\n\n- [x] Nettoyer\n- [x] Publier", provenance: "original" },
		]);
		const { rows } = await base.db.query(`select from item_texts t join item_texts o on o.item_id = t.item_id and o.provenance = 'original'
			where t.item_id = $1 and t.provenance = 'automatic' and t.translated_at = o.updated_at`, [item]);
		expect(rows).toHaveLength(1);
		await check(author.id, item, 2, "Nettoyer", false);
		expect((await texts(item)).map(({ todo }) => todo.split("\n")[2])).toEqual(["- Clean", "- Nettoyer"]);
		expect(await base.as(null, "select lang from revisions where item_id = $1 and kind = 'text_edited'", [item])).toHaveLength(3);
	});

	it("are ticked by the people who can edit, and only if the list did not change", async () => {
		const item = await request("Table des haltes", { todo: "Trouver\nPublier" });
		await build("Les haltes", { sections: [item] });
		await expect(check(null, item, 1, "Trouver", true)).rejects.toThrow(/permission denied/);
		await expect(check(passer.id, item, 1, "Trouver", true)).rejects.toThrow("error.edit.not_yours");
		await expect(check(owner.id, item, 1, "Publier", true)).rejects.toThrow("error.task.changed");
		await expect(check(owner.id, item, 3, "", true)).rejects.toThrow("error.task.changed");
		await check(owner.id, item, 1, "Trouver", true);
		await expect(check(owner.id, await publish(owner.id, "Projet", { todo: "Trouver" }), 1, "Trouver", true)).rejects.toThrow("error.item.unknown");
	});
});

it("says what a project lets others reuse", async () => {
	const project = await publish(owner.id, "Carnet", { offers: ["api", "data"], url: "https://example.org/carnet" }, { maintain: true });
	expect(await card(project)).toMatchObject({ offers: ["api", "data"] });
	expect(await base.as(passer.id, "update items set offers = '{code}' where id = $1 returning id", [project])).toEqual([]);
	await expect(base.as(owner.id, "update items set offers = '{person}' where id = $1", [project])).rejects.toThrow(/only_projects_offer/);
	await expect(publish(owner.id, "Table", { type: "standard", offers: ["api"] })).rejects.toThrow(/only_projects_offer/);
});

it("turns the suggestions once written as messages into links, without telling anyone again", async () => {
	const last = "20270102150000_solutions_as_links.sql";
	const files = readdirSync("supabase/migrations").toSorted();
	const old = await openDatabase(files.filter((file) => file < last));
	const [ruth, robin] = [await old.signUp("Ruth"), await old.signUp("Robin")];
	const add = async (who: string, title: string, fields: Record<string, unknown>) => (await old.as<{ id: string }>(who,
		"select publish($1::jsonb) as id", [JSON.stringify({ item: newItem(title, fields), maintain: false })]))[0]!.id;
	const wanted = await add(ruth.id, "Liste des fontaines", { type: "data", isMissing: true });
	const work = await add(robin.id, "Fontaines", { type: "data", url: "https://example.org/fontaines" });
	await old.as(robin.id, "select add_solution($1, $2, 'fr', 'Une piste.')", [wanted, work]);
	await old.as(ruth.id, "select add_solution($1, $2, 'fr', 'La même.')", [wanted, work]);
	await old.db.exec("alter table items disable trigger user; update items set stage = 'build' where is_missing; alter table items enable trigger user");
	const count = async () => (await old.db.query<{ n: number }>("select count(*)::int as n from revisions")).rows[0]!.n;
	const before = await count();

	for (const file of files.filter((one) => one >= last)) await old.db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
	expect(await old.as(null, "select solutions, stage, is_missing from item_cards where id = $1", [wanted]))
		.toEqual([{ solutions: [work], stage: null, is_missing: true }]);
	expect(await old.as(null, "select author from links where verb = 'solves'")).toEqual([{ author: robin.id }]);
	expect(await old.as(null, "select body from message_texts where provenance = 'original' order by body")).toEqual([{ body: "La même." }, { body: "Une piste." }]);
	expect(await count()).toBe(before);
	// The rules of the links watch again.
	await expect(old.as(robin.id, "insert into links(from_item, verb, to_item, author) values ($1, 'solves', $2, $3)", [wanted, work, robin.id]))
		.rejects.toThrow("error.solution");
}, 60_000);

it("keeps task threads through moves and edits and rejects replies across tasks", async () => {
	const page = await request("Task threads", { todo: "One\nTwo" });
	const ids = async () => (await base.as<{id:string}>(null, "select id from request_tasks where item_id=$1 order by place",[page])).map(row => row.id);
	const [a,b] = await ids();
	expect(a).toBeTruthy();
	expect(b).not.toBe(a);
	const post = (task: string, parent: string | null) => base.as<{id:string}>(author.id,
		"select add_task_message($1,$2,$3,'en','A comment') as id",[page,task,parent]);
	const [root] = await post(a!,null);
	await post(a!,root!.id);
	await expect(post(b!,root!.id)).rejects.toThrow("error.message.unknown");
	await edit(author.id,page,"todo = E'Two\\nOne'");
	expect(await ids()).toEqual([b,a]);
	await edit(author.id,page,"todo = E'Two\\nRenamed'");
	expect(await ids()).toEqual([b,a]);
	await edit(author.id,page,"todo = 'Two'");
	await expect(post(a!,null)).rejects.toThrow("error.task.changed");
});
