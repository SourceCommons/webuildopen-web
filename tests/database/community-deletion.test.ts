import { beforeAll, expect, it } from "vitest";
import { newItem, openDatabase, type Visitor } from "./database";

let base: Awaited<ReturnType<typeof openDatabase>>;
let creator: string;
let other: string;
let admin: string;

beforeAll(async () => {
	base = await openDatabase();
	creator = (await base.signUp("Ruth")).id;
	other = (await base.signUp("Camille")).id;
	admin = (await base.signUp("Émile")).id;
	await base.db.query("insert into superadmins(profile_id) values ($1)", [admin]);
	await base.db.query("insert into moderators(profile_id) values ($1)", [other]);
}, 60_000);

async function publish(who: string, title: string, spaces: string[], fields = {}) {
	const [row] = await base.as<{ id: string }>(who, "select publish($1::jsonb) as id",
		[JSON.stringify({ item: newItem(title, { spaces, ...fields }), maintain: true })]);
	return row!.id;
}
const remove = (who: Visitor, space: string) => base.as(who, "select delete_space($1)", [space]);
const rights = (who: Visitor, space: string) => base.as(who, "select can_delete from space_cards where id = $1", [space]);
const spaces = (id: string) => base.as(null, "select communities from item_cards where id = $1", [id]);
const assign = (who: Visitor, id: string, names: string[]) => base.as(who, "select assign_project($1, $2, 'en')", [id, names]);

it("lets the creator remove their own community without deleting pages or other links", async () => {
	const project = await publish(creator, "Atlas", ["Maps", "Trails"]);
	const resource = await publish(creator, "Tiles", ["Maps"], { type: "data", url: "https://example.org/tiles" });
	const request = await publish(creator, "Paths", ["Maps"], { type: "api", isMissing: true });
	await base.as(other, "insert into community_members(community_id) values ('maps')");
	expect(await rights(null, "maps")).toEqual([{ can_delete: false }]);
	expect(await rights(creator, "maps")).toEqual([{ can_delete: true }]);
	await expect(remove(null, "maps")).rejects.toThrow(/permission denied/);
	await expect(remove(other, "maps")).rejects.toThrow("error.space.delete");
	await expect(base.as(creator, "delete from communities")).rejects.toThrow(/permission denied/);
	await remove(creator, "maps");
	expect(await rights(admin, "maps")).toEqual([]);
	expect(await base.as(null, "select * from community_members")).toEqual([]);
	expect(await spaces(project)).toEqual([{ communities: ["trails"] }]);
	for (const id of [resource, request]) expect(await spaces(id)).toEqual([{ communities: [] }]);
});

it("rechecks authorship even for a hidden page or a deleted author", async () => {
	await publish(creator, "Index", ["Archive"]);
	expect(await rights(creator, "archive")).toEqual([{ can_delete: true }]);
	const foreign = await publish(other, "Books", ["Archive"], { type: "data", isMissing: true });
	await base.db.query("update items set status = 'hidden' where id = $1", [foreign]);
	expect(await rights(creator, "archive")).toEqual([{ can_delete: false }]);
	await expect(remove(creator, "archive")).rejects.toThrow("error.space.delete");
	await base.db.query("update items set created_by = null where id = $1", [foreign]);
	await expect(remove(creator, "archive")).rejects.toThrow("error.space.delete");
	expect(await rights(admin, "archive")).toEqual([{ can_delete: true }]);
	await remove(admin, "archive");
});

it("keeps empty communities accessible for deletion", async () => {
	const id = await publish(other, "Botany", ["Trees"]);
	await base.as(other, "select set_spaces($1, '{}', 'en')", [id]);
	expect(await rights(null, "trees")).toEqual([]);
	expect(await rights(other, "trees")).toEqual([{ can_delete: true }]);
	await remove(other, "trees");
});

it("only lets superadmins assign published projects still without communities", async () => {
	const project = await publish(other, "Survey", ["Geography"]);
	const linked = await publish(creator, "Terrain", ["Geography", "Hiking"]);
	const resource = await publish(other, "Heights", ["Geography"], { type: "data", url: "https://example.org/heights" });
	const inbox = (who: string) => base.as(who, "select id from unassigned_projects where id = any($1)", [[project, linked, resource]]);
	await expect(remove(other, "geography")).rejects.toThrow("error.space.delete");
	await remove(admin, "geography");
	expect(await inbox(admin)).toEqual([{ id: project }]);
	expect(await inbox(creator)).toEqual([]);
	await expect(assign(null, project, ["Hiking"])).rejects.toThrow(/permission denied/);
	await expect(assign(creator, project, ["Hiking"])).rejects.toThrow("error.edit.not_yours");
	await expect(assign(admin, resource, ["Hiking"])).rejects.toThrow("error.project.assigned");
	await expect(assign(admin, project, [])).rejects.toThrow("error.spaces.required");
	await expect(assign(admin, project, ["Admin"])).rejects.toThrow("error.spaces.name");
	await assign(admin, project, ["Hiking", "New trails"]);
	expect(await inbox(admin)).toEqual([]);
	await expect(assign(admin, project, ["Elsewhere"])).rejects.toThrow("error.project.assigned");
	expect(await spaces(project)).toEqual([{ communities: ["hiking", "new-trails"] }]);
	expect(await spaces(linked)).toEqual([{ communities: ["hiking"] }]);
});

it("protects a community with another person's resource and checks the admin session again", async () => {
	const former = (await base.signUp("Robin")).id;
	await base.db.query("insert into superadmins(profile_id) values ($1)", [former]);
	await publish(creator, "Alpine garden", ["Plants"]);
	await publish(other, "Flora", ["Plants"], { type: "data", url: "https://example.org/flora" });
	await expect(remove(creator, "plants")).rejects.toThrow("error.space.delete");
	expect(await rights(former, "plants")).toEqual([{ can_delete: true }]);
	await base.db.query("delete from auth.sessions where user_id = $1", [former]);
	await expect(remove(former, "plants")).rejects.toThrow("error.space.delete");
	expect(await rights(former, "plants")).toEqual([{ can_delete: false }]);
});
