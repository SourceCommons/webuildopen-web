import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { newItem, openDatabase, type Visitor } from "./database";

let base: Awaited<ReturnType<typeof openDatabase>>;
let author: { id: string; page: string };
let builder: { id: string; page: string };
let passer: { id: string; page: string };
let admin: { id: string; page: string };

beforeAll(async () => {
	base = await openDatabase();
	[author, builder, passer, admin] = [
		await base.signUp("Ruth"), await base.signUp("Camille"), await base.signUp("Robin"), await base.signUp("Émile"),
	];
	await base.db.query("insert into superadmins(profile_id) values ($1)", [admin.id]);
}, 60_000);

/** Nobody publishes this fast: the limits per minute start again with each test. */
beforeEach(async () => {
	for (const table of ["items", "links", "revisions"]) {
		await base.db.exec(`alter table ${table} disable trigger user; update ${table} set created_at = created_at - interval '2 minutes'; alter table ${table} enable trigger user`);
	}
});

async function publish(who: string, title: string, { maintain = true, ...fields }: Record<string, unknown> = {}) {
	const [row] = await base.as<{ id: string }>(who, "select publish($1::jsonb) as id",
		[JSON.stringify({ item: newItem(title, fields), maintain })]);
	return row!.id;
}
const request = (who: string, title: string, maintain = false) => publish(who, title, { type: "data", isMissing: true, maintain });
const need = (who: string, from: string, to: string) =>
	base.as(who, "insert into links(from_item, verb, to_item, author) values ($1, 'needs', $2, $3)", [from, to, who]);
const open = (who: Visitor, item: string, goal = "Aller de Vancouver à Toronto sans quitter le globe.", lang = "fr") =>
	base.as(who, "select open_build($1, $2, $3)", [item, lang, goal]);
const move = (who: Visitor, item: string, target: string, outcome: string | null = null, address: string | null = null) =>
	base.as(who, "select move_stage($1, $2, $3, $4)", [item, target, outcome, address]);
const card = async (item: string, who: Visitor = null) =>
	(await base.as<{ stage: string | null; outcome: string | null; moved_url: string | null; can_manage: boolean; is_missing: boolean }>(
		who, "select stage, outcome, moved_url, can_manage, is_missing from item_cards where id = $1", [item]))[0]!;
const steps = (item: string) => base.as(null,
	"select kind, after, url from revisions where item_id = $1 and kind in ('stage_changed', 'built', 'text_edited') order by id", [item]);

/** A request with two projects of two people behind it. */
async function wanted(title: string) {
	const item = await request(author.id, title);
	await need(author.id, await publish(author.id, `${title} un`), item);
	await need(builder.id, await publish(builder.id, `${title} deux`), item);
	return item;
}

describe("a group build", () => {
	it("starts from a request that two projects need, and says when it is done", async () => {
		const item = await request(author.id, "Globe commun");
		await expect(open(author.id, item)).rejects.toThrow("error.stage.projects");
		const first = await publish(author.id, "Ville en relief");
		await need(author.id, first, item);
		await expect(open(author.id, item)).rejects.toThrow("error.stage.projects");
		await need(builder.id, await publish(builder.id, "Ville du port"), item);
		await expect(open(null, item)).rejects.toThrow(/permission denied/);
		await expect(open(passer.id, item)).rejects.toThrow("error.stage.not_yours");
		for (const goal of ["", "   ", "x".repeat(201)]) await expect(open(author.id, item, goal)).rejects.toThrow("error.goal");
		await open(author.id, item, "  Aller d’une ville \n à l’autre. ");
		expect(await card(item, author.id)).toMatchObject({ stage: "build", outcome: null, is_missing: true, can_manage: true });
		expect(await steps(item)).toEqual([{ kind: "stage_changed", after: { stage: "build", goal: "Aller d’une ville à l’autre." }, url: null }]);
		await expect(open(author.id, item)).rejects.toThrow("error.stage.changed");
	});

	it("can be opened by a project that needs it, and the author keeps a say", async () => {
		const item = await wanted("Carte des sentiers");
		await open(builder.id, item);
		const team = await base.db.query("select person, role, visible from private.team where page = $1 order by role", [item]);
		expect(team.rows).toEqual([
			{ person: author.id, role: "maintainer", visible: false }, { person: builder.id, role: "owner", visible: true },
		]);
		expect((await card(item, author.id)).can_manage).toBe(true);
		expect((await card(item, passer.id)).can_manage).toBe(false);
		await move(author.id, item, "request");
		expect((await card(item)).stage).toBeNull();
	});

	it("stays with its team when the request already has one", async () => {
		const item = await request(author.id, "Relevés de crue", true);
		await need(builder.id, await publish(builder.id, "Rivières"), item);
		await need(author.id, await publish(author.id, "Digues"), item);
		await expect(open(builder.id, item)).rejects.toThrow("error.stage.not_yours");
		await open(author.id, item);
		expect((await card(item)).stage).toBe("build");
	});

	it("goes live with its address, as anything people build", async () => {
		const item = await wanted("Palettes");
		await open(author.id, item);
		await base.as(author.id, "select mark_built($1, 'https://example.org/palettes', 'project', 'MIT')", [item]);
		expect(await card(item)).toMatchObject({ stage: "live", is_missing: false });
		expect((await steps(item)).map((step) => step.kind)).toEqual(["stage_changed", "built"]);
		await expect(move(author.id, item, "request")).rejects.toThrow("error.stage.changed");
	});

	it("has its sentence translated with the rest of the page", async () => {
		const item = await wanted("Horaires");
		await open(author.id, item);
		const [row] = await base.as<{ job: { target: string; lang: string; source_at: string; fields: Record<string, string> } }>(
			author.id, "select claim_translation() as job");
		expect(row!.job).toMatchObject({ target: item, lang: "en", fields: { goal: "Aller de Vancouver à Toronto sans quitter le globe." } });
		const fields = { ...row!.job.fields, title: "Timetables", goal: "Go from Vancouver to Toronto on the globe." };
		await base.as(author.id, "select save_translation('item', $1, 'en', $2, $3::jsonb)", [item, row!.job.source_at, JSON.stringify(fields)]);
		expect(await base.as(null, "select lang, goal, provenance from item_texts where item_id = $1 order by lang", [item])).toEqual([
			{ lang: "en", goal: fields.goal, provenance: "automatic" },
			{ lang: "fr", goal: "Aller de Vancouver à Toronto sans quitter le globe.", provenance: "original" },
		]);
	});

});

describe("closing", () => {
	it("has three outcomes, and an address when the work moved", async () => {
		const item = await request(author.id, "Liste des puits");
		await expect(move(passer.id, item, "closed", "solved")).rejects.toThrow("error.stage.not_yours");
		await expect(move(null, item, "closed", "solved")).rejects.toThrow(/permission denied/);
		for (const outcome of [null, "other"]) await expect(move(author.id, item, "closed", outcome)).rejects.toThrow("error.stage.outcome");
		for (const address of [null, "http://example.org", "javascript:alert(1)"]) {
			await expect(move(author.id, item, "closed", "moved", address)).rejects.toThrow("error.url");
		}
		await move(author.id, item, "closed", "moved", "https://example.org/puits");
		expect(await card(item)).toMatchObject({ stage: null, outcome: "moved", moved_url: "https://example.org/puits" });
		await expect(move(author.id, item, "closed", "solved")).rejects.toThrow("error.stage.changed");
		await move(author.id, item, "open");
		expect(await card(item)).toMatchObject({ stage: null, outcome: null, moved_url: null });
		await move(author.id, item, "closed", "stopped", "https://example.org/ignored");
		expect(await card(item)).toMatchObject({ outcome: "stopped", moved_url: null });
		expect(await steps(item)).toEqual([
			{ kind: "stage_changed", after: { stage: "closed", outcome: "moved" }, url: "https://example.org/puits" },
			{ kind: "stage_changed", after: { stage: "open" }, url: null },
			{ kind: "stage_changed", after: { stage: "closed", outcome: "stopped" }, url: null },
		]);
	});

	it("keeps the stage for later, and refuses new projects, a start and an address meanwhile", async () => {
		const item = await wanted("Nuages");
		await open(author.id, item);
		await move(author.id, item, "closed", "solved");
		expect(await card(item)).toMatchObject({ stage: "build", outcome: "solved" });
		const late = await publish(passer.id, "Météo");
		await expect(need(passer.id, late, item)).rejects.toThrow("error.stage.closed");
		await expect(base.as(author.id, "select mark_built($1, 'https://example.org/n', 'data', null)", [item])).rejects.toThrow("error.stage.closed");
		await move(author.id, item, "open");
		expect(await card(item)).toMatchObject({ stage: "build", outcome: null });
		await need(passer.id, late, item);
	});

	it("only concerns what started as a request", async () => {
		const project = await publish(author.id, "Atlas");
		await expect(move(author.id, project, "closed", "solved")).rejects.toThrow("error.stage.changed");
	});

	it("never lets anyone write the columns directly", async () => {
		const item = await request(author.id, "Ponts", true);
		for (const column of ["stage = 'build'", "outcome = 'solved'", "moved_url = 'https://example.org'"]) {
			await expect(base.as(author.id, `update items set ${column} where id = $1`, [item])).rejects.toThrow(/permission denied/);
		}
		await expect(base.as(author.id, "insert into items(type, is_missing, stage) values ('data', true, 'build')")).rejects.toThrow(/permission denied/);
	});
});

it("tells the projects that need it and the people who discussed it", async () => {
	const item = await wanted("Marées");
	await base.as(passer.id, "select add_message($1, 'fr', 'Je suis intéressé.')", [item]);
	await open(author.id, item);
	const news = (who: string) => base.as(who, "select kind from my_news(200) where item_id = $1 and kind = 'stage_changed'", [item]);
	expect(await news(builder.id)).toHaveLength(1);
	expect(await news(passer.id)).toHaveLength(1);
	expect(await news(author.id)).toEqual([]);
	expect(await news(admin.id)).toEqual([]);
});

describe("a superadmin", () => {
	it("edits, links, closes and deletes any page without joining its team", async () => {
		const project = await publish(author.id, "Refuges");
		const other = await publish(builder.id, "Cols");
		const item = await request(author.id, "Altitudes", true);
		expect((await card(project, admin.id)).can_manage).toBe(true);
		expect(await base.as(admin.id, "update item_texts set summary = 'Corrigé.' where item_id = $1 and lang = 'fr' returning item_id", [project])).toHaveLength(1);
		expect(await base.as(admin.id, "update items set license = 'MIT' where id = $1 returning id", [project])).toHaveLength(1);
		await need(admin.id, project, item);
		await open(admin.id, item, "Trois massifs couverts.");
		await base.as(admin.id, "select change_team($1, null, 'contributor', 'github', 'someone')", [project]);
		await base.as(admin.id, "select set_spaces($1, '{Montagne}', 'fr')", [project]);
		await move(admin.id, item, "closed", "stopped");
		const teams = await base.db.query("select from item_maintainers where profile_id = $1 and item_id = any($2)", [admin.id, [project, item]]);
		expect(teams.rows).toEqual([]);
		// Still someone who can use the project and say so.
		await base.as(admin.id, "select declare_use($1, 'fr', null, null)", [project]);
		const message = await base.as<{ id: string }>(builder.id, "select add_message($1, 'fr', 'Un mot.') as id", [project]);
		expect(await base.as(admin.id, "delete from messages where id = $1 returning id", [message[0]!.id])).toHaveLength(1);
		await base.as(admin.id, "select delete_item($1)", [item]);
		await base.as(admin.id, "select delete_item($1)", [other]);
		expect(await base.as(null, "select id from items where id = any($1)", [[item, other]])).toEqual([]);
	});

	it("loses these rights with the session", async () => {
		const former = await base.signUp("Alix");
		await base.db.query("insert into superadmins(profile_id) values ($1)", [former.id]);
		const project = await publish(author.id, "Bivouacs");
		expect((await card(project, former.id)).can_manage).toBe(true);
		await base.db.query("delete from auth.sessions where user_id = $1", [former.id]);
		expect((await card(project, former.id)).can_manage).toBe(false);
		await expect(base.as(former.id, "select delete_item($1)", [project])).rejects.toThrow("error.edit.not_yours");
	});
});

it.each([true, false])("counts two resources or a project and a resource (mixed=%s)", async mixed => {
	const item = await request(author.id, "Atlas " + mixed);
	const resource = (name: string) => publish(builder.id, name, { type: "data", url: "https://example.org/" + name });
	const first = mixed ? await publish(builder.id, "City") : await resource("Contours");
	const second = await resource("Water" + mixed);
	const suggest = async (work: string) => (await base.as<{ id: string }>(passer.id,
		"select add_solution($1,$2,'en','Try this') as id", [item, work]))[0]!.id;
	if (mixed) await need(builder.id, first, item);
	else await suggest(first);
	await suggest(first);
	await expect(open(author.id, item)).rejects.toThrow("error.stage.projects");
	await expect(suggest(item)).rejects.toThrow("error.solution");
	const message = await suggest(second);
	await expect(open(passer.id, item)).rejects.toThrow("error.stage.not_yours");
	await base.as(passer.id, "delete from messages where id=$1", [message]);
	await expect(open(author.id, item)).rejects.toThrow("error.stage.projects");
	await suggest(second);
	await open(author.id, item);
	expect((await card(item)).stage).toBe("build");
});
