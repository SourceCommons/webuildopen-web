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
