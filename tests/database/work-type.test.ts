import { expect, it } from "vitest";
import { newItem, openDatabase } from "./database";

it("keeps the same published page and limits type changes to its managers", async () => {
	const base = await openDatabase();
	const owner = await base.signUp("Ruth");
	const other = await base.signUp("Émile");
	const publish = async (item: object) =>
		(await base.as<{ id: string }>(owner.id, "select publish($1) as id", [JSON.stringify({ item, maintain: true })]))[0]!.id;
	const work = await publish(newItem("Reader"));
	const request = await publish(newItem("Maps", { type: "data", isMissing: true }));
	const change = (type: string, target = work, visitor = owner.id) =>
		base.as(visitor, "update items set type=$2 where id=$1 returning type", [target, type]);
	await expect(change("code")).rejects.toThrow("error.edit.resource_url");
	await expect(change("project", request)).rejects.toThrow("error.type");
	await expect(change("standard")).rejects.toThrow("error.type");
	expect(await change("api", work, other.id)).toEqual([]);
	await base.as(owner.id, "update items set type='data', url='https://example.org/maps' where id=$1", [work]);
	expect(await change("project")).toEqual([{ type: "project" }]);
	expect(await base.as(null, "select kind from revisions where item_id=$1 and kind='type_edited'", [work])).toHaveLength(2);
	await base.as(owner.id, "insert into links (from_item,verb,to_item) values ($1,'needs',$2)", [work, request]);
	await expect(change("code")).rejects.toThrow("error.edit.needs");
	await base.db.close();
}, 60000);
