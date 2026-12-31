import { beforeAll, describe, expect, it } from "vitest";
import { openDatabase, type Visitor } from "./database";

type Person = { id: string; page: string };
let base: Awaited<ReturnType<typeof openDatabase>>;
let emile: Person;
let ruth: Person;

const publish = async (who: Person, title: string, options: { type?: string; isMissing?: boolean; maintain?: boolean; forProject?: string } = {}) => {
	const { type = "project", isMissing = false, maintain = false, forProject } = options;
	const [row] = await base.as<{ id: string }>(who.id, "select publish($1::jsonb) as id", [JSON.stringify({
		item: { type, isMissing, lang: "en", title, summary: "A test.", url: null, license: null, spaces: [] },
		maintain, ...(forProject ? { forProject } : {}),
	})]);
	return row?.id ?? "";
};
const remove = (who: Visitor, item: string) => base.as(who, "select delete_item($1)", [item]);
const exists = async (item: string) => (await base.as(null, "select 1 from items where id = $1", [item])).length === 1;
const news = async (who: Visitor) =>
	(await base.as<{ kind: string }>(who, "select kind from my_news()")).map((row) => row.kind);
const unread = async (who: Visitor) => (await base.as<{ count: number }>(who, "select unread_news() as count"))[0]?.count;

beforeAll(async () => {
	base = await openDatabase();
	emile = await base.signUp("Emile");
	ruth = await base.signUp("Ruth");
}, 60_000);

describe("deleting", () => {
	it("is for the people of a page, and takes everything with it", async () => {
		const project = await publish(emile, "Roots", { maintain: true });
		await base.as(ruth.id, "select add_message($1, 'en', 'Hello')", [project]);
		await expect(remove(null, project)).rejects.toThrow(/permission denied/);
		await expect(remove(ruth.id, project)).rejects.toThrow("error.edit.not_yours");
		await remove(emile.id, project);
		expect(await exists(project)).toBe(false);
		const { rows } = await base.db.query("select 1 from messages where item_id = $1", [project]);
		expect(rows).toEqual([]);
	});

	it("is for whoever added a page, until someone looks after it", async () => {
		const page = await publish(emile, "Reader", { type: "code" });
		await expect(remove(ruth.id, page)).rejects.toThrow("error.edit.not_yours");
		await base.db.query("insert into superadmins(profile_id) values ($1)", [ruth.id]);
		await base.as(ruth.id, "select claim($1)", [page]);
		await expect(remove(emile.id, page)).rejects.toThrow("error.edit.not_yours");
		await remove(ruth.id, page);
		expect(await exists(page)).toBe(false);
	});

	it("spares a request that someone else counts on, and the pages of people", async () => {
		const mine = await publish(emile, "Trees", { maintain: true });
		const theirs = await publish(ruth, "Papers", { maintain: true });
		const request = await publish(emile, "Registers", { type: "data", isMissing: true, forProject: mine });
		await base.as(ruth.id, "insert into links (from_item, verb, to_item, origin, author) values ($1, 'needs', $2, 'declared', $3)", [theirs, request, ruth.id]);
		await expect(remove(emile.id, request)).rejects.toThrow("error.delete.needed");
		await remove(ruth.id, theirs);
		await remove(emile.id, request);
		expect(await exists(request)).toBe(false);
		await expect(remove(emile.id, emile.page)).rejects.toThrow("error.edit.not_yours");
		await remove(emile.id, mine);
	});
});

describe("news", () => {
	it("tells what others did around one's pages, until it is read", async () => {
		const project = await publish(emile, "Maps", { maintain: true });
		expect(await news(emile.id)).toEqual([]);
		await base.as(ruth.id, "select add_message($1, 'en', 'Nice')", [project]);
		await base.as(emile.id, "select add_message($1, 'en', 'Thanks')", [project]);
		expect(await news(emile.id)).toEqual(["message_added"]);
		// Ruth wrote there: the answer is news for her.
		expect(await news(ruth.id)).toEqual(["message_added"]);
		expect(await unread(emile.id)).toBe(1);
		await base.as(emile.id, "select read_news()");
		expect(await unread(emile.id)).toBe(0);
		expect(await unread(ruth.id)).toBe(1);
		await expect(news(null)).rejects.toThrow(/permission denied/);
		await expect(base.as(ruth.id, "select news_seen_at from profiles")).rejects.toThrow(/permission denied/);
	});
});

describe("a photo of one's own", () => {
	const file = "0a1b2c3d-1111-4222-8333-444455556666.webp";
	const profile = async () =>
		(await base.as(null, "select has_photo, photo_version, drawing from profiles where id = $1", [ruth.id]))[0];

	it("goes in one's own folder, then replaces the drawing", async () => {
		const add = (who: Person, folder: Person) =>
			base.as(who.id, "insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${folder.id}/${file}`]);
		await expect(add(emile, ruth)).rejects.toThrow(/row-level security/);
		await expect(base.as(ruth.id, "select set_photo($1)", [file])).rejects.toThrow("error.photo");
		await add(ruth, ruth);
		await expect(base.as(emile.id, "select set_photo($1)", [file])).rejects.toThrow("error.photo");
		await base.as(ruth.id, "select save_profile('en', 'Ruth', '', '', null, (select own_drawing from profiles where id = $1))", [ruth.id]);
		expect(await base.as(ruth.id, "select set_photo($1) as former", [file])).toEqual([{ former: null }]);
		expect(await profile()).toEqual({ has_photo: true, photo_version: "0a1b2c3d", drawing: null });
		expect(await base.as(null, "select * from photo_of($1)", [ruth.id])).toEqual([{ address: `${ruth.id}/${file}`, is_shown: true }]);
	});

	it("stops at a few files per person", async () => {
		const add = (number: number) => base.as(emile.id, "insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${emile.id}/${number}.webp`]);
		for (let number = 0; number < 10; number++) await add(number);
		await expect(add(10)).rejects.toThrow(/row-level security/);
	});

	it("can be taken away, which brings the GitHub photo back", async () => {
		await base.db.query(`update auth.users set raw_user_meta_data = raw_user_meta_data || '{"avatar_url": "https://avatars.githubusercontent.com/u/7?v=4"}' where id = $1`, [ruth.id]);
		expect(await base.as(ruth.id, "select set_photo(null) as former")).toEqual([{ former: `${ruth.id}/${file}` }]);
		expect(await profile()).toEqual({ has_photo: true, photo_version: null, drawing: null });
		expect(await base.as(ruth.id, "select set_photo(null) as former")).toEqual([{ former: null }]);
		await expect(base.as(null, "select set_photo(null)")).rejects.toThrow(/permission denied/);
	});
});
