import { beforeAll, describe, expect, it } from "vitest";
import { newItem, openDatabase } from "./database";

let base: Awaited<ReturnType<typeof openDatabase>>;
let a: string, b: string, c: string, profile: string;
const send = "insert into direct_messages(recipient, lang, body) values ($1, 'fr', 'Bonjour') returning id";
const read = "select body from direct_messages";
beforeAll(async () => {
	base = await openDatabase();
	a = (await base.signUp("Alice")).id;
	const bob = await base.signUp("Bob");
	b = bob.id;
	profile = bob.page;
	c = (await base.signUp("Cal")).id;
}, 60000);

describe("private messages", () => {
	it("separates direct messages from public discussions, even in the database", async () => {
		await expect(base.as(a, "select add_message($1, 'fr', 'Texte')", [profile])).rejects.toThrow(/row-level security/);
		await base.as(a, send, [b]);
		for (const who of [a, b]) {
			expect(await base.as(who, read)).toEqual([{ body: "Bonjour" }]);
			expect(await base.as(who, "select * from my_conversations()")).toHaveLength(1);
		}
		await expect(base.as(null, read)).rejects.toThrow(/permission denied/);
		expect(await base.as(c, read)).toEqual([]);
		expect(await base.as(c, "select * from my_conversations()")).toEqual([]);
		expect(await base.as(null, "select * from messages")).toEqual([]);
		expect(await base.as(null, "select * from revisions where kind = 'message_added'")).toEqual([]);
		await expect(base.as(a, send, [a])).rejects.toThrow(/check constraint/);
		await expect(base.as(a, "update direct_messages set recipient = $1", [c])).rejects.toThrow(/permission denied/);
		await expect(base.as(c, "insert into direct_messages(sender, recipient, lang, body) values ($1, $2, 'en', 'x')", [a, b])).rejects.toThrow(/permission denied/);
	});

	it("reserves editing and deletion to the author and discards old translations", async () => {
		for (const who of [b, c]) {
			expect(await base.as(who, "update direct_messages set body = 'x' returning id")).toEqual([]);
			expect(await base.as(who, "delete from direct_messages returning id")).toEqual([]);
			expect(await base.as(who, "select claim_translation() as job")).toEqual([{ job: null }]);
		}
		const [row] = await base.as<{job: {target: string; source_at: string; kind: string}}>(a, "select claim_translation() as job");
		expect(row?.job.kind).toBe("direct");
		await base.as(a, "select save_translation('direct',$1,'en',$2,'{\"text\":\"Hello\"}')", [row!.job.target, row!.job.source_at]);
		expect(await base.as(b, "select translations from direct_messages")).toEqual([{ translations: { en: "Hello" } }]);
		expect((await base.db.query("select result from private.translation_runs")).rows).toEqual([{ result: null }]);
		await base.as(a, "update direct_messages set body = 'Bonsoir'");
		expect(await base.as(b, "select body, translations, edited_at is not null as edited from direct_messages"))
			.toEqual([{ body: "Bonsoir", translations: {}, edited: true }]);
		await base.as(a, "delete from direct_messages");
		expect(await base.as(b, read)).toEqual([]);
	});

	it("counts only incoming messages, with private, per-message read state", async () => {
		const counts = "select unread_by_sender() as counts";
		const mark = "delete from unread_messages where message_id = $1 returning message_id";
		const [first] = await base.as(a, send, [b]);
		const [next] = await base.as(a, send, [b]);
		await base.as(c, send, [b]);
		await expect(base.as(null, counts)).rejects.toThrow(/permission denied/);
		for (const user of [a, c]) {
			expect(await base.as(user, counts)).toEqual([{ counts: {} }]);
			expect(await base.as(user, mark, [first!.id])).toEqual([]);
			expect(await base.as(user, "select * from unread_messages")).toEqual([]);
		}
		expect(await base.as(b, counts)).toEqual([{ counts: { [a]: 2, [c]: 1 } }]);
		await base.as(b, mark, [first!.id]);
		await base.as(b, mark, [first!.id]);
		await base.as(a, "update direct_messages set body = 'Salut' where id = $1", [first!.id]);
		expect(await base.as(b, counts)).toEqual([{ counts: { [a]: 1, [c]: 1 } }]);
		await base.as(a, "delete from direct_messages where id = $1", [next!.id]);
		expect(await base.as(b, counts)).toEqual([{ counts: { [c]: 1 } }]);
	});

	it("removes both sides on account deletion", async () => {
		await base.as(a, send, [b]);
		await base.as(b, send, [a]);
		await base.db.query("delete from auth.users where id = $1", [b]);
		expect(await base.as(a, read)).toEqual([]);
		expect((await base.db.query("select * from unread_messages")).rows).toEqual([]);
	});

	it("allows an author to edit a public comment without leaving an old translation", async () => {
		const [item] = await base.as(a, "select publish($1::jsonb) as id", [JSON.stringify({ item: newItem("Atlas"), maintain: true })]);
		const [m] = await base.as(a, "select add_message($1, 'fr', 'Début') as id", [item!.id]);
		await base.db.query("insert into message_texts values ($1, 'en', 'automatic', 'Start')", [m!.id]);
		const edit = "update message_texts set body = 'Suite', lang = 'en' where provenance = 'original' returning body";
		expect(await base.as(c, edit)).toEqual([]);
		expect(await base.as(a, edit)).toHaveLength(1);
		expect(await base.as(null, "select body from message_texts")).toEqual([{ body: "Suite" }]);
	});
});
