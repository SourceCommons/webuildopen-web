import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { newItem, openDatabase } from "./database";

it("keeps one kind of project, and what it lets others reuse", async () => {
	const base = await openDatabase();
	const owner = await base.signUp("Ruth");
	const other = await base.signUp("Émile");
	const publish = async (item: object) =>
		(await base.as<{ id: string }>(owner.id, "select publish($1) as id", [JSON.stringify({ item, maintain: true })]))[0]!.id;
	const read = async (id: string) => (await base.as(null, "select type, offers from items where id=$1", [id]))[0];
	const work = await publish(newItem("Reader", { type: "code", url: "https://example.org/reader" }));
	expect(await read(work)).toEqual({ type: "project", offers: ["code"] });
	const request = await publish(newItem("Maps", { type: "data", isMissing: true }));
	expect(await read(request)).toEqual({ type: "data", offers: [] });
	const change = (type: string, target = work, visitor = owner.id) =>
		base.as(visitor, "update items set type=$2 where id=$1 returning type, offers", [target, type]);
	await expect(change("project", request)).rejects.toThrow("error.type");
	await expect(change("standard")).rejects.toThrow("error.type");
	expect(await change("api", work, other.id)).toEqual([]);
	expect(await change("api")).toEqual([{ type: "project", offers: ["api"] }]);
	// A project that was only data can now ask for something.
	await base.as(owner.id, "insert into links (from_item,verb,to_item) values ($1,'needs',$2)", [work, request]);
	// Once a request goes live, it is a project too.
	await base.as(owner.id, "select mark_built($1, 'https://example.org/maps', 'data', null)", [request]);
	expect(await read(request)).toEqual({ type: "project", offers: ["data"] });
	await base.db.close();
}, 60000);

it("turns the former resources into projects without touching anything else", async () => {
	const folder = "supabase/migrations/";
	const files = readdirSync(folder).toSorted();
	const last = "20270102180000_one_kind_of_project.sql";
	const base = await openDatabase(files.filter(file => file < last));
	const owner = await base.signUp("Ruth");
	const publish = async (item: object) =>
		(await base.as<{ id: string }>(owner.id, "select publish($1) as id", [JSON.stringify({ item, maintain: true })]))[0]!.id;
	await publish(newItem("Tiles", { type: "data", url: "https://example.org/tiles" }));
	await publish(newItem("Maps", { type: "model", isMissing: true }));
	await publish(newItem("Atlas", { offers: ["api"] }));
	const all = async () => (await base.db.query<Record<string, unknown>>("select * from items order by created_at, id")).rows;
	const lines = async () => (await base.db.query("select * from revisions order by id")).rows;
	const [before, history] = [await all(), await lines()];
	await base.db.exec(readFileSync(folder + last, "utf8"));
	expect(await all()).toEqual(before.map(row => row.type === "data" && !row.is_missing ? { ...row, type: "project", offers: ["data"] } : row));
	expect(await lines()).toEqual(history);
	await base.db.close();
}, 60000);
