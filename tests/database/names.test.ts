import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { DRAWINGS, drawingName, drawingNamed } from "~/lib/domain/drawings";
import { openDatabase } from "./database";

const MIGRATION = "_animal_names.sql";
type Database = Awaited<ReturnType<typeof openDatabase>>;
let base: Database;

interface Account { id: string; display_name: string; own_drawing: number; drawing: number | null; item_id: string }
const account = async (id: string) => {
	const { rows } = await base.db.query<Account>("select id, display_name, own_drawing, drawing, item_id from profiles where id = $1", [id]);
	if (!rows[0]) throw new Error("No such account");
	return rows[0];
};
const rename = (id: string, name: string) => base.as(id, "select save_profile('fr', $1, '', '', null, null)", [name]);

describe("the name given to an account", () => {
	beforeAll(async () => {
		base = await openDatabase();
	}, 60_000);

	it("is the one of a drawing, with the same lists as the site", async () => {
		const { rows } = await base.db.query<{ name: string }>("select private.drawing_name(n) as name from generate_series(0, $1::int) as n order by n", [DRAWINGS - 1]);
		expect(rows.map((row) => row.name)).toEqual(Array.from({ length: DRAWINGS }, (_, number) => drawingName(number)));
	});

	it("is unique, and shown by the picture", async () => {
		const people = [];
		for (let index = 0; index < 40; index++) people.push(await account((await base.signUp(`g${index}`, "google")).id));
		expect(new Set(people.map((one) => one.display_name)).size).toBe(40);
		for (const one of people) expect(drawingNamed(one.display_name)).toBe(one.own_drawing);
		const [text] = await base.as(null, "select title, slug from item_texts where item_id = $1 and lang = 'fr'", [people[0]?.item_id]);
		expect(text).toEqual({ title: people[0]?.display_name, slug: people[0]?.display_name.toLowerCase() });
	});

	it("leaves a public name alone, which still gets a drawing", async () => {
		const ada = await account((await base.signUp("Ada")).id);
		expect(ada.display_name).toBe("Ada");
		expect(ada.own_drawing).toBeGreaterThanOrEqual(0);
	});

	it("can be changed, and nobody else can take it meanwhile", async () => {
		const mine = await account((await base.signUp("one", "google")).id);
		const other = await base.signUp("Bob");
		const spaced = mine.display_name.replace(/(?<=[a-z])(?=[A-Z])/, " ");
		for (const name of [mine.display_name, mine.display_name.toLowerCase(), spaced]) {
			await expect(rename(other.id, name)).rejects.toThrow("error.name.given");
		}
		// Someone whose public name is the same gets another one.
		const twin = await account((await base.signUp(mine.display_name)).id);
		expect(twin.display_name).not.toBe(mine.display_name);
		await rename(mine.id, "Marie Tremblay");
		expect((await account(mine.id)).display_name).toBe("Marie Tremblay");
		// Names that people choose may be alike.
		await rename(other.id, "Marie Tremblay");
		expect((await account(other.id)).display_name).toBe("Marie Tremblay");
	});

	it("keeps other people's drawings out of both the list of choices and profile saves", async () => {
		const first = await account((await base.signUp("Hugo")).id);
		const other = await account((await base.signUp("Eli")).id);
		const taken = async (id: string) => (await base.as<{ taken: number[] }>(id, "select taken_drawings() as taken"))[0]?.taken ?? [];
		const save = (p: Account, n: number) => base.as(p.id, "select save_profile('en', $1, '', '', null, $2)", [p.display_name, n]);
		const free = await taken(first.id);
		expect(free).toContain(other.own_drawing);
		expect(free).not.toContain(first.own_drawing);
		await expect(save(first, other.own_drawing)).rejects.toThrow("error.drawing.taken");
		const number = Array.from({ length: DRAWINGS }, (_, n) => n).find((n) => n !== first.own_drawing && !free.includes(n))!;
		await save(first, number);
		expect(await taken(other.id)).toContain(number);
		await expect(save(other, number)).rejects.toThrow("error.drawing.taken");
	});

	it("gets a number once all of them are taken", async () => {
		await base.db.query("insert into slug_redirects (lang, slug, item_id) select 'fr', lower(private.drawing_name(n)), (select item_id from profiles limit 1) from generate_series(0, $1::int) as n on conflict do nothing", [DRAWINGS - 1]);
		const late = await account((await base.signUp("late", "google")).id);
		expect(late.display_name).toBe(`${drawingName(late.own_drawing)}2`);
	});

	it("cannot be reached from outside", async () => {
		const someone = await base.signUp("Eve");
		await expect(base.as(someone.id, "select private.free_drawing()")).rejects.toThrow(/permission denied/);
		await expect(base.as(someone.id, "update profiles set own_drawing = 1")).rejects.toThrow(/permission denied/);
	});
});

describe("the accounts from before", () => {
	it("lose their number, and keep their words, their address and their history", async () => {
		const files = readdirSync(join(import.meta.dirname, "../../supabase/migrations")).toSorted();
		const at = files.findIndex((file) => file.endsWith(MIGRATION));
		base = await openDatabase(files.slice(0, at));
		const person = await base.signUp("nobody", "google");
		const quiet = await base.signUp("quiet", "google");
		const ruth = await base.signUp("Ruth");
		const former = `Person ${person.id.slice(0, 4)}`;
		await base.as(person.id, "select save_profile('fr', $1, 'Dessine.', '', null, 9000)", [former]);
		const [job] = await base.as<{ job: { source_at: string } }>(person.id, "select claim_translation() as job");
		await base.as(person.id, "select save_translation('item', $1, 'en', $2, $3::jsonb)", [
			person.page, job?.job.source_at, JSON.stringify({ title: former, summary: "Draws.", body: "", already: "", todo: "" }),
		]);
		const history = async () => (await base.db.query("select id, kind, author from revisions order by id")).rows;
		const before = await history();
		const [{ address } = { address: "" }] = (await base.db.query<{ address: string }>("select slug as address from item_texts where item_id = $1 and lang = 'fr'", [person.page])).rows;

		for (const file of files.slice(at)) await base.db.exec(readFileSync(join(import.meta.dirname, "../../supabase/migrations", file), "utf8"));

		for (const { id, page } of [person, quiet]) {
			const now = await account(id);
			expect(drawingNamed(now.display_name)).toBe(now.own_drawing);
			const { rows } = await base.db.query<{ title: string; slug: string }>("select title, slug from item_texts where item_id = $1", [page]);
			expect(rows).toHaveLength(2);
			for (const row of rows) expect(row).toEqual({ title: now.display_name, slug: now.display_name.toLowerCase() });
		}
		const now = await account(person.id);
		expect(now.drawing).toBe(now.own_drawing);
		expect(now.drawing).toBe(9000 % DRAWINGS);
		const { rows: words } = await base.db.query("select provenance, summary from item_texts where item_id = $1 order by lang", [person.page]);
		expect(words).toEqual([{ provenance: "automatic", summary: "Draws." }, { provenance: "original", summary: "Dessine." }]);
		expect(await base.as(null, "select item_id from slug_redirects where lang = 'fr' and slug = $1", [address])).toEqual([{ item_id: person.page }]);
		expect(await history()).toEqual(before);
		expect(await account(ruth.id)).toMatchObject({ display_name: "Ruth", drawing: null });
		const [waiting] = await base.as<{ job: unknown }>(person.id, "select claim_translation() as job");
		expect(waiting?.job).toBeNull();
	}, 60_000);
});
