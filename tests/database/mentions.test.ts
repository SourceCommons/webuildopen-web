import { revisionRows } from "~/lib/repository/supabase-rows";
import { expect, it } from "vitest";
import { newItem, openDatabase } from "./database";

it("only indexes published pages and the latest public mention in each discussion", async () => {
	const base = await openDatabase();
	const { id, page } = await base.signUp("Émile");
	const publish = async (title: string, summary: string) =>
		(await base.as<{ id: string }>(id, "select publish($1) as id", [JSON.stringify({ item: newItem(title, { summary }), maintain: true })]))[0]!.id;
	const source = await publish("Sources", "Avec @emile et @emile.");
	await publish("Autre", "a@emile.org, @emile-2 et `@emile`");
	const say = async () => (await base.as<{ id: string }>(id, "select add_message($1, 'fr', 'Merci @emile !') as id", [source]))[0]!.id;
	const first = await say();
	const last = await say();
	const mentions = (viewer: string | null = null) => base.as(viewer, "select * from mentions_of($1)", [page]);
	expect(await base.as(null, "select * from mention_suggestions('emi')")).toEqual([{ item_id: page }]);
	expect(await base.as(null, "select * from mentioned_pages(array['emile'])")).toEqual([{ handle: "emile", item_id: page }]);
	const onPage = { item_id: source, message_id: null };
	expect(await mentions()).toEqual([{ item_id: source, message_id: last }, onPage]);
	await base.db.query("update messages set status = 'hidden' where id = $1", [last]);
	expect(await mentions()).toEqual([{ item_id: source, message_id: first }, onPage]);
	await base.db.query("delete from messages where id = $1", [first]);
	expect(await mentions()).toEqual([onPage]);
	await base.db.query("update items set status = 'hidden' where id = $1", [source]);
	expect(await mentions(id)).toEqual([]);
	expect(await base.as(id, "select * from mention_suggestions('sources')")).toEqual([]);
	await base.db.close();
}, 60000);

it("links replies and personal mentions once, only to their recipients, including mentions added by edits", async () => {
	const base = await openDatabase();
	const { id: writer } = await base.signUp("Writer");
	const { id: reader } = await base.signUp("Reader");
	const { id: other } = await base.signUp("Other");
	const feed = (who: string | null) => base.as(who, "select e->>'reason' as reason, e->>'message_id' as message from news_feed() e");
	const count = (who: string) => base.as(who, "select unread_news() as n").then(rows => rows[0]?.n);
	const page = (await base.as<{id: string}>(writer, "select publish($1) as id", [
		JSON.stringify({ item: newItem("Test", { summary: "Thanks @reader, @reader and @writer." }), maintain: true }),
	]))[0]!.id;
	expect(await feed(reader)).toEqual([{ reason: "mention", message: null }]);
	expect(await feed(writer)).toEqual([]);
	expect(await feed(other)).toEqual([]);
	await expect(feed(null)).rejects.toThrow(/permission denied/);
	await expect(base.as(other, "select * from private.mentions")).rejects.toThrow(/permission denied/);
	const parent = (await base.as<{id: string}>(reader, "select add_message($1,'en','Hi!') as id", [page]))[0]!.id;
	await base.as(reader, "select read_news()");
	// The clock counts in milliseconds here: the reply must not fall in the same one.
	await new Promise(resolve => setTimeout(resolve, 5));
	const reply = (await base.as<{id: string}>(writer, "select add_reply($1,$2,'en','Hello @reader! @other @other') as id", [page,parent]))[0]!.id;
	const audience = (who: string) => base.as<{ id: string }>(who, "select comment_audience($1) as id", [reply]);
	expect((await audience(writer)).map(row => row.id).toSorted()).toEqual([reader, other].toSorted());
	expect(await audience(other)).toEqual([]);
	expect(await feed(reader)).toContainEqual({ reason: "reply", message: reply });
	expect(await count(reader)).toBe(1);
	const raw = await base.as<{ entry: unknown }>(reader, "select news_feed() as entry");
	expect(revisionRows.parse(raw.map(row => row.entry))[0]).toMatchObject({ reason: "reply", messageId: reply });
	expect(await feed(other)).toEqual([{ reason: "mention", message: reply }]);
	expect(await count(other)).toBe(1);
	await base.as(other, "select read_news()");
	const change = (text: string) => base.as(writer, "update message_texts set body=$2 where message_id=$1", [reply,text]);
	await change("Hello again @other!");
	expect(await count(other)).toBe(0);
	await change("test@other.com and `@other`");
	expect(await feed(other)).toEqual([]);
	await change("With @other");
	expect(await count(other)).toBe(1);
	await base.db.query("update messages set status='hidden' where id=$1", [reply]);
	expect(await feed(other)).toEqual([]);
	expect(await count(reader)).toBe(0);
	await base.db.query("delete from messages where id=$1", [reply]);
	expect(await feed(other)).toEqual([]);
	await base.as(writer, "update item_texts set summary='New @other' where item_id=$1 and lang='fr'", [page]);
	expect(await feed(other)).toEqual([{ reason: "mention", message: null }]);
	await base.db.query("update items set status='hidden' where id=$1", [page]);
	expect(await feed(other)).toEqual([]);
	await base.db.close();
}, 60000);
