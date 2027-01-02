import { beforeAll, describe, expect, it } from "vitest";
import { newItem, openDatabase, type Visitor } from "./database";

type Database = Awaited<ReturnType<typeof openDatabase>>;
interface Job {
	kind: string;
	target: string;
	lang: string;
	source_lang: string;
	source_at: string;
	fields: Record<string, string>;
}

let base: Database;
let ruth: { id: string; page: string };
let emile: { id: string; page: string };
let project: string;

const claim = async (who: Visitor) =>
	(await base.as<{ claim_translation: Job | null }>(who, "select claim_translation()"))[0]?.claim_translation ?? null;
const take = async (who: Visitor): Promise<Job> => {
	const job = await claim(who);
	if (!job) throw new Error("No text to translate.");
	return job;
};
const save = async (who: Visitor, job: Job, fields: Record<string, string>) =>
	(await base.as<{ save_translation: boolean }>(
		who, "select save_translation($1, $2, $3, $4, $5::jsonb)",
		[job.kind, job.target, job.lang, job.source_at, JSON.stringify(fields)],
	))[0]?.save_translation;
const english = async (id: string) =>
	(await base.as<Record<string, string>>(
		null, "select title, summary, slug, provenance, updated_by from item_texts where item_id = $1 and lang = 'en'", [id],
	))[0];
const translated = { title: "Old papers", summary: "Useful for trying.", body: "", already: "", todo: "" };

beforeAll(async () => {
	base = await openDatabase();
	[ruth, emile] = [await base.signUp("Ruth"), await base.signUp("Émile")];
	const [row] = await base.as<{ publish: string }>(
		ruth.id, "select public.publish($1::jsonb)", [JSON.stringify({ item: newItem("Vieux papiers"), maintain: true })],
	);
	project = row?.publish ?? "";
}, 60_000);

describe("automatic translations", () => {
	it("are out of reach without an account, and for what someone else wrote", async () => {
		await expect(claim(null)).rejects.toThrow(/permission denied/);
		expect(await claim(emile.id)).toBeNull();
		await expect(base.as(ruth.id, "select private.waiting_translations($1)", [ruth.id])).rejects.toThrow(/permission denied/);
		await expect(base.as(ruth.id, "select * from private.translation_runs")).rejects.toThrow(/permission denied/);
		await expect(base.as(ruth.id, "update item_texts set translated_at = now()")).rejects.toThrow(/permission denied/);
	});

	it("give a text to one request at a time, and keep the result with its own address", async () => {
		const job = await take(ruth.id);
		expect(job).toMatchObject({ kind: "item", target: project, lang: "en", source_lang: "fr", fields: { title: "Vieux papiers" } });
		expect(await claim(ruth.id)).toBeNull();
		expect(await save(emile.id, job, translated)).toBe(false);
		expect(await save(ruth.id, job, translated)).toBe(true);
		expect(await english(project)).toMatchObject({ title: "Old papers", slug: "old-papers", provenance: "automatic" });
		expect(await base.as(null, "select slug from slug_redirects where item_id = $1 and lang = 'en'", [project])).toEqual([{ slug: "vieux-papiers" }]);
		expect(await base.as(null, "select 1 from revisions where item_id = $1 and kind = 'text_edited'", [project])).toEqual([]);
		// Once done, the same answer changes nothing.
		expect(await save(ruth.id, job, { ...translated, title: "Twice" })).toBe(false);
		expect(await claim(ruth.id)).toBeNull();
	});

	it("are made again when the original changes, and thrown away when it changes meanwhile", async () => {
		const rewrite = "update item_texts set summary = $2 where item_id = $1 and lang = 'fr'";
		await base.as(ruth.id, rewrite, [project, "Lire de vieux papiers."]);
		const late = await take(ruth.id);
		expect(late.fields.summary).toBe("Lire de vieux papiers.");
		await base.as(ruth.id, rewrite, [project, "Lire et classer de vieux papiers."]);
		expect(await save(ruth.id, late, translated)).toBe(false);
		await base.db.exec("update private.translation_runs set created_at = now() - interval '3 minutes' where done_at is null");
		const job = await take(ruth.id);
		expect(await save(ruth.id, job, { ...translated, summary: "Read and sort old papers." })).toBe(true);
		expect(await english(project)).toMatchObject({ summary: "Read and sort old papers.", provenance: "automatic" });
	});

	it("never replace what a person wrote", async () => {
		await base.as(ruth.id, "update item_texts set title = 'Old family papers' where item_id = $1 and lang = 'en'", [project]);
		expect(await english(project)).toMatchObject({ provenance: "reviewed", updated_by: ruth.id });
		await base.as(ruth.id, "update item_texts set summary = 'Autre chose.' where item_id = $1 and lang = 'fr'", [project]);
		expect(await claim(ruth.id)).toBeNull();
	});

	it("of an open page come from its creator, or from the last person who rewrote it", async () => {
		const [row] = await base.as<{ publish: string }>(
			ruth.id, "select public.publish($1::jsonb)",
			[JSON.stringify({ item: newItem("Liste des espèces", { type: "data", isMissing: true }), maintain: false })],
		);
		expect(await claim(emile.id)).toBeNull();
		await base.as(emile.id, "update item_texts set summary = 'Reconnaître un oiseau.' where item_id = $1 and lang = 'fr'", [row?.publish]);
		expect((await take(emile.id)).target).toBe(row?.publish);
		await base.db.query("delete from items where id = $1", [row?.publish]);
	});

	it("cover messages, in both languages when neither is the original", async () => {
		await base.as(emile.id, "select add_message($1, 'es', 'Tengo 80 páginas.')", [project]);
		for (const text of ["J’ai 80 pages.", "I have 80 pages."]) {
			const job = await take(emile.id);
			expect(job).toMatchObject({ kind: "message", source_lang: "es", fields: { text: "Tengo 80 páginas." } });
			expect(await save(emile.id, job, { text })).toBe(true);
		}
		expect(await claim(emile.id)).toBeNull();
		const texts = await base.as<{ provenance: string }>(
			null, "select provenance from message_texts t join messages m on m.id = t.message_id where m.item_id = $1", [project],
		);
		expect(texts.map((text) => text.provenance).toSorted()).toEqual(["automatic", "automatic", "original"]);
	});

	it("stop asking for a text that always fails", async () => {
		const [row] = await base.as<{ add_message: string }>(emile.id, "select add_message($1, 'fr', 'Un texte difficile.')", [project]);
		for (let attempt = 0; attempt < 4; attempt++) {
			expect((await take(emile.id)).target).toBe(row?.add_message);
			await base.db.exec("update private.translation_runs set created_at = now() - interval '3 minutes' where done_at is null");
		}
		expect(await claim(emile.id)).toBeNull();
		await base.db.query("delete from messages where id = $1", [row?.add_message]);
		const { rows } = await base.db.query("select result from private.translation_runs where target = $1 and done_at is not null", [project]);
		expect(rows[0]).toMatchObject({ result: { title: "Old papers" } });
	});

	it("stop at the limit of the day, for one person then for everyone", async () => {
		await base.as(emile.id, "select add_message($1, 'fr', 'Encore un message.')", [project]);
		const spend = (who: string, characters: number) => base.db.query(
			"insert into private.translation_runs (profile_id, target, lang, source_at, characters, done_at) values ($1, gen_random_uuid(), 'fr', now(), $2, now())",
			[who, characters],
		);
		await spend(emile.id, 60_000);
		expect(await claim(emile.id)).toBeNull();
		await base.db.query("delete from private.translation_runs where profile_id = $1", [emile.id]);
		await spend(ruth.id, 250_000);
		expect(await claim(emile.id)).toBeNull();
		await base.db.query("delete from private.translation_runs");
		expect((await claim(emile.id))?.fields.text).toBe("Encore un message.");
	});
});

it("fills in missing tasks without overwriting a reviewed page", async () => {
	const { id } = await base.signUp("TaskEditor");
	const [row] = await base.as<{ publish: string }>(id, "select publish($1::jsonb)", [JSON.stringify({
		item: newItem("Inventaire", { type: "data", isMissing: true, todo: "Relire\nPublier" }), maintain: true,
	})]);
	const item = row!.publish;
	await base.as(id, "update item_texts set title='Catalogue',summary='Reviewed' where item_id=$1 and lang='en'", [item]);
	const job = await take(id);
	expect(job).toMatchObject({ kind:"tasks", lang:"en", target:item, fields:{todo:"Relire\nPublier"} });
	expect(await save(id,job,{todo:"Proofread\nPublish"})).toBe(true);
	expect(await base.as(null,"select title,summary,todo,provenance from item_texts where item_id=$1 and lang='en'",[item]))
		.toEqual([{title:"Catalogue",summary:"Reviewed",todo:"Proofread\nPublish",provenance:"reviewed"}]);
});
