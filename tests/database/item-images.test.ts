import { beforeAll, expect, it } from "vitest";
import { newItem, openDatabase, type Visitor } from "./database";

let base: Awaited<ReturnType<typeof openDatabase>>;
let owner: string;
let reader: string;
const picture = "UklGRi4AAABXRUJQVlA4TCEAAAAvz8JZAAdQrIqUuf8BAEX6/58i+p/63//+97///e//SgEA";
const submission = (title: string, extra = {}, maintain = true) =>
	JSON.stringify({ item: newItem(title, extra), maintain });
const publish = async (page: string, bytes = picture) =>
	(await base.as<{ id: string }>(owner, "select publish_with_image($1, $2) as id", [page, bytes]))[0]!.id;
const version = async (item: string, who: Visitor = null) =>
	(await base.as<{ v: string }>(who, "select item_image_version($1) as v", [item]))[0]!.v;
const read = (id: string, v: string) => base.as(null, "select item_image($1, $2) as picture", [id, v]);
const save = (who: Visitor, id: string, v: string | null, bytes: string | null) =>
	base.as(who, "select set_item_image($1, $2, $3)", [id, v, bytes]);

beforeAll(async () => {
	base = await openDatabase();
	owner = (await base.signUp("Lou")).id;
	reader = (await base.signUp("Marie")).id;
}, 60_000);

it("uses the page's rights and rejects stale edits, even when removing the image", async () => {
	const id = await publish(submission("Atlas"));
	const first = await version(id);
	expect(await read(id, first)).toEqual([{ picture }]);
	await expect(save(null, id, first, null)).rejects.toThrow(/permission denied/);
	await expect(save(reader, id, first, picture)).rejects.toThrow("error.edit.not_yours");
	await expect(save(reader, id, first, null)).rejects.toThrow("error.edit.not_yours");
	await save(owner, id, first, picture);
	const next = await version(id);
	expect(next).not.toBe(first);
	expect(await read(id, first)).toEqual([{ picture: null }]);
	await expect(save(owner, id, first, null)).rejects.toThrow("error.image.changed");
	await expect(save(owner, id, null, picture)).rejects.toThrow("error.image.changed");
	await save(owner, id, next, null);
	expect(await version(id)).toBeNull();
	await save(owner, id, null, picture);
	expect(await version(id)).toBeTruthy();
	await base.db.query("update items set status = 'hidden' where id = $1", [id]);
	expect(await version(id)).toBeNull();
	expect(await read(id, await version(id, owner))).toEqual([{ picture: null }]);
	await base.db.query("delete from items where id = $1", [id]);
	expect((await base.db.query("select from private.item_images where item_id = $1", [id])).rows).toEqual([]);
});

it("allows an editor to illustrate an open resource", async () => {
	const id = await publish(submission("Stations", { type: "data", url: "https://example.org" }, false));
	await save(reader, id, await version(id), picture);
	expect(await read(id, await version(id))).toEqual([{ picture }]);
});

it("refuses a request, a standard, unreadable or oversized pictures without publishing a partial page", async () => {
	const count = async () => base.as(null, "select count(*) from items");
	const before = await count();
	await expect(publish(submission("Forêts", { type: "data", isMissing: true }))).rejects.toThrow(/row-level security/);
	await expect(publish(submission("Format", { type: "standard", url: "https://example.org" }))).rejects.toThrow(/row-level security/);
	await expect(publish(submission("Lacs"), "AA==")).rejects.toThrow("error.photo");
	await expect(publish(submission("Villes"), picture.repeat(10000))).rejects.toThrow("error.photo");
	expect(await count()).toEqual(before);
});
