import { expect, it } from "vitest";
import { newItem, openDatabase } from "./database";

it("shares totals across languages and keeps individual reactions private", async () => {
	const base = await openDatabase();
	const a = await base.signUp("Alice");
	const b = await base.signUp("Bob");
	const [page] = await base.as<{ id: string }>(a.id, "select publish($1::jsonb) as id",
		[JSON.stringify({ item: newItem("Atlas"), maintain: true })]);
	const id = page!.id;
	const summary = (user: string | null) => base.as(user,
		"select visits::int, likes::int, thanks::int, loves::int, wows::int, my_reaction from item_cards where id=$1", [id]);
	const react = (user: string | null, choice: string | null) => base.as(user, "select react($1,$2)", [id, choice]);
	const visit = (who: string | null, source: string) => base.as(who,
		"select visit_page($1,$2)::int as views", [id, source.repeat(32)]);
	expect(await visit(null, "a")).toEqual([{ views: 1 }]);
	const expiry = async () => (await base.db.query<{ deadline: Date; seconds: number }>(
		"select expires_at as deadline, extract(epoch from expires_at - now())::int as seconds from private.recent_visits where item_id=$1", [id])).rows[0]!;
	const first = await expiry();
	expect(first.seconds).toBeGreaterThanOrEqual(58);
	expect(first.seconds).toBeLessThanOrEqual(60);
	expect(await visit(a.id, "a")).toEqual([{ views: 1 }]);
	expect((await expiry()).deadline).toEqual(first.deadline);
	expect(await visit(a.id, "b")).toEqual([{ views: 2 }]);
	await expect(base.as(null, "select * from private.recent_visits")).rejects.toThrow(/permission denied/);
	await expect(base.as(a.id, "select private.visit_page($1)", [id])).rejects.toThrow(/permission denied/);
	await expect(react(null, "like")).rejects.toThrow(/permission denied/);
	await expect(react(a.id, "other")).rejects.toThrow(/check constraint/);
	await expect(base.as(b.id, "update page_counts set visits=999 where item_id=$1", [id])).rejects.toThrow(/permission denied/);
	await expect(base.as(a.id, "insert into reactions values ($1,$2,'wow')", [id,b.id])).rejects.toThrow(/permission denied/);
	await react(a.id, "like");
	await react(a.id, "like");
	await react(b.id, "thanks");
	expect(await summary(null)).toEqual([{ visits: 2, likes: 1, thanks: 1, loves: 0, wows: 0, my_reaction: null }]);
	expect(await base.as(null, "select * from reactions")).toEqual([]);
	expect(await base.as(a.id, "select choice from reactions")).toEqual([{ choice: "like" }]);
	expect(await summary(b.id)).toMatchObject([{ my_reaction: "thanks" }]);
	await react(a.id, "love");
	await react(a.id, "love");
	expect(await summary(a.id)).toMatchObject([{ likes: 0, loves: 1, thanks: 1, my_reaction: "love" }]);
	expect(await summary(null)).toMatchObject([{ loves: 1, my_reaction: null }]);
	await react(a.id, "wow");
	expect(await summary(null)).toMatchObject([{ likes: 0, loves: 0, thanks: 1, wows: 1 }]);
	await react(b.id, "love");
	await react(a.id, null);
	await base.db.query("delete from auth.users where id=$1", [b.id]);
	expect(await summary(null)).toEqual([{ visits: 2, likes: 0, thanks: 0, loves: 0, wows: 0, my_reaction: null }]);
	await base.db.query("update private.recent_visits set expires_at=now() where item_id=$1", [id]);
	expect(await visit(null, "a")).toEqual([{ views: 3 }]);
	expect(await visit(null, "a")).toEqual([{ views: 3 }]);
	expect((await base.db.query("select * from private.recent_visits")).rows).toHaveLength(1);
	await react(a.id, "wow");
	await base.db.query("update items set status='hidden' where id=$1", [id]);
	expect(await base.as(null, "select visit_page($1) as visits", [id])).toEqual([{ visits: null }]);
	expect(await base.as(null, "select * from page_counts where item_id=$1", [id])).toEqual([]);
	await expect(react(a.id, "thanks")).rejects.toThrow(/error.item.unknown/);
	await base.db.query("delete from items where id=$1", [id]);
	expect((await base.db.query("select * from reactions")).rows).toEqual([]);
	expect((await base.db.query("select * from page_counts")).rows).toEqual([]);
}, 60000);

it("counts one vote per account on a visible comment and hides voter identities", async () => {
	const base = await openDatabase();
	const a = await base.signUp("Alice");
	const b = await base.signUp("Bob");
	const [page] = await base.as<{ id: string }>(a.id, "select publish($1::jsonb) as id",
		[JSON.stringify({ item: newItem("Trails"), maintain: true })]);
	const id = page!.id;
	const [message] = await base.as<{ id: string }>(a.id, "select add_message($1, 'en', 'Try this.') as id", [id]);
	const target = message!.id;
	const read = (user: string | null) => base.as(user, "select * from message_votes($1)", [id]);
	const vote = (user: string | null, enabled: boolean) => base.as(user, "select * from vote_message($1,$2)", [target, enabled]);
	await expect(vote(null, true)).rejects.toThrow(/permission denied/);
	await expect(base.as(a.id, "select * from private.message_upvotes")).rejects.toThrow(/permission denied/);
	await expect(base.as(b.id, "insert into private.message_upvotes values ($1,$2)", [target, a.id])).rejects.toThrow(/permission denied/);
	expect(await vote(b.id, true)).toEqual([{ total: 1, mine: true }]);
	expect(await vote(b.id, true)).toEqual([{ total: 1, mine: true }]);
	expect(await read(null)).toEqual([{ message_id: target, total: 1, mine: false }]);
	expect(await read(a.id)).toMatchObject([{ total: 1, mine: false }]);
	expect(await vote(a.id, true)).toEqual([{ total: 2, mine: true }]);
	expect(await vote(a.id, false)).toEqual([{ total: 1, mine: false }]);
	expect(await vote(a.id, false)).toEqual([{ total: 1, mine: false }]);
	expect(await read(b.id)).toMatchObject([{ total: 1, mine: true }]);
	await base.db.query("delete from auth.users where id=$1", [b.id]);
	expect(await read(null)).toMatchObject([{ total: 0, mine: false }]);
	await base.db.query("update messages set status='hidden' where id=$1", [target]);
	expect(await read(a.id)).toEqual([]);
	await expect(vote(a.id, true)).rejects.toThrow(/error.message.unknown/);
	await base.db.query("update messages set status='published' where id=$1", [target]);
	await vote(a.id, true);
	await base.db.query("update items set status='hidden' where id=$1", [id]);
	expect(await read(null)).toEqual([]);
	await expect(vote(a.id, true)).rejects.toThrow(/error.message.unknown/);
	await base.db.query("delete from messages where id=$1", [target]);
	expect((await base.db.query("select * from private.message_upvotes")).rows).toEqual([]);
}, 60000);

it("only accepts direct replies to visible comments on this page and preserves the thread on deletion", async () => {
	const base = await openDatabase();
	const a = await base.signUp("Alice");
	const b = await base.signUp("Bob");
	const publish = async (name: string) => (await base.as<{ id: string }>(a.id, "select publish($1::jsonb) as id",
		[JSON.stringify({ item: newItem(name), maintain: true })]))[0]!.id;
	const page = await publish("Trails");
	const other = await publish("Atlas");
	const root = (await base.as<{ id: string }>(a.id, "select add_message($1, 'en', 'A question') as id", [page]))[0]!.id;
	const reply = (user: string | null, parent: string, item = page) => base.as<{ id: string }>(user,
		"select add_reply($1,$2,'en','A reply') as id", [item, parent]);
	await expect(reply(null, root)).rejects.toThrow(/permission denied/);
	await expect(reply(b.id, root, other)).rejects.toThrow(/error.message.unknown/);
	const child = (await reply(b.id, root))[0]!.id;
	await expect(reply(a.id, child)).rejects.toThrow(/error.message.unknown/);
	await expect(base.as(b.id, "insert into messages(item_id,parent_id) values($1,$2)", [page, child])).rejects.toThrow(/error.message.unknown/);
	await expect(base.as(b.id, "update messages set parent_id=null where id=$1", [child])).rejects.toThrow(/permission denied/);
	await base.as(b.id, "select declare_use($1,'en','Review', null)", [page]);
	const review = (await base.db.query<{ id: string }>("select message_id as id from private.uses where item_id=$1", [page])).rows[0]!.id;
	await expect(reply(a.id, review)).rejects.toThrow(/error.message.unknown/);
	await base.db.query("update messages set status='hidden' where id=$1", [root]);
	await expect(reply(b.id, root)).rejects.toThrow(/error.message.unknown/);
	await base.db.query("delete from messages where id=$1", [root]);
	expect(await base.as(null, "select parent_id from messages where id=$1", [child])).toEqual([{ parent_id: root }]);
	await expect(reply(b.id, root)).rejects.toThrow(/error.message.unknown/);
	await expect(base.as(b.id, "insert into messages(id,item_id) values($1,$2)", [root, page])).rejects.toThrow(/error.message.unknown/);
}, 60000);
