import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, expect, it } from "vitest";
import { newItem, openDatabase, type Visitor } from "./database";

let base: Awaited<ReturnType<typeof openDatabase>>;
let creator: string;
let member: string;
let other: string;
let admin: string;
let page: string;

beforeAll(async () => {
	base = await openDatabase();
	[creator, member, other, admin] = [
		(await base.signUp("Ruth")).id, (await base.signUp("Camille")).id, (await base.signUp("Robin")).id, (await base.signUp("Émile")).id,
	];
	await base.db.query("insert into superadmins(profile_id) values ($1)", [admin]);
	page = await publish(creator, "Atlas", ["Maps"]);
	await base.as(member, "insert into community_members(community_id) values ('maps')");
}, 60_000);

async function publish(who: string, title: string, spaces: string[], fields = {}) {
	const [row] = await base.as<{ id: string }>(who, "select publish($1::jsonb) as id",
		[JSON.stringify({ item: newItem(title, { spaces, ...fields }), maintain: true })]);
	return row!.id;
}
const space = async (who: Visitor, id = "maps") => (await base.as<{ efforts: number; can_manage: boolean; backdrop: string | null }>(
	who, "select efforts, can_manage, backdrop from space_cards where id = $1", [id]))[0]!;
const name = (who: Visitor, person: string, named: boolean) => base.as(who, "select name_space_admin('maps', $1, $2)", [person, named]);
const paint = (who: Visitor, picture: string | null, previous: string | null = null) =>
	base.as(who, "select set_space_backdrop('maps', $1, $2)", [previous, picture]);
const drawing = (inside = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 4"><path d="M0 0h10v4z" fill="url(#a)"/>${inside}</svg>`;

it("is looked after by who started it, and by the members they name", async () => {
	expect((await space(creator)).can_manage).toBe(true);
	expect((await space(admin)).can_manage).toBe(true);
	for (const who of [null, member, other]) expect((await space(who)).can_manage).toBe(false);
	await expect(name(null, member, true)).rejects.toThrow(/permission denied/);
	await expect(name(member, member, true)).rejects.toThrow("error.space.manage");
	await expect(name(creator, other, true)).rejects.toThrow("error.space.member");
	await name(creator, member, true);
	expect((await space(member)).can_manage).toBe(true);
	// Naming others stays with the person who started the community.
	await base.as(other, "insert into community_members(community_id) values ('maps')");
	await expect(name(member, other, true)).rejects.toThrow("error.space.manage");
	await name(member, member, false);
	expect((await space(member)).can_manage).toBe(false);
});

it("takes the role back from someone who leaves, and never gives it to who joins", async () => {
	await name(admin, member, true);
	await base.as(member, "delete from community_members where community_id = 'maps'");
	await expect(base.as(member, "insert into community_members(community_id, is_admin) values ('maps', true)")).rejects.toThrow(/permission denied/);
	await base.as(member, "insert into community_members(community_id) values ('maps')");
	expect((await space(member)).can_manage).toBe(false);
	await expect(base.as(member, "update community_members set is_admin = true")).rejects.toThrow(/permission denied/);
});

it("keeps one drawing, for its admins only, and refuses a stale form", async () => {
	await expect(paint(null, drawing())).rejects.toThrow(/permission denied/);
	await expect(paint(other, drawing())).rejects.toThrow("error.space.manage");
	await paint(creator, drawing());
	const { backdrop } = await space(null);
	expect(await base.as(null, "select space_backdrop('maps', $1) as svg", [backdrop])).toEqual([{ svg: drawing() }]);
	await expect(paint(creator, drawing("<g/>"))).rejects.toThrow("error.image.changed");
	await paint(admin, drawing("<g/>"), backdrop);
	await expect(paint(creator, null, backdrop)).rejects.toThrow("error.image.changed");
	await paint(creator, null, (await space(null)).backdrop);
	expect((await space(null)).backdrop).toBeNull();
	await expect(base.as(creator, "insert into private.space_backdrops(community_id, picture) values ('maps', $1)", [drawing()])).rejects.toThrow(/permission denied/);
});

it("refuses a drawing that runs something, calls an address or weighs too much", async () => {
	for (const inside of [
		"<script>alert(1)</script>", "<foreignObject/>", '<image href="https://example.org/a.png"/>', '<g onload="x()"/>', "<g/onclick='x()'/>",
		'<use href="https://example.org/a.svg#b"/>', "<use xlink:href='//example.org/a.svg#b'/>", '<a href="#x">x</a>',
		'<g style="fill:url(https://example.org/a)"/>', "<style>@import 'x'</style>", "<animate/>", "<!-- x -->", "<?xml-stylesheet href='#'?>",
	]) await expect(paint(creator, drawing(inside)), inside).rejects.toThrow("error.backdrop");
	await expect(paint(creator, `<!DOCTYPE svg>${drawing()}`)).rejects.toThrow("error.backdrop");
	await expect(paint(creator, drawing(" ".repeat(500_000)))).rejects.toThrow("error.backdrop");
	await paint(creator, drawing('<use href="#a"/><use xlink:href=\'#b\'/>'));
	await paint(creator, null, (await space(null)).backdrop);
});

it("says what it is about in both languages", async () => {
	const describe = (who: string, fr: string, en: string) => base.as(who, "select describe_space('maps', $1, $2)", [fr, en]);
	await expect(describe(other, "Rien", "Nothing")).rejects.toThrow("error.space.manage");
	await expect(describe(creator, "x".repeat(201), "")).rejects.toThrow("error.space.summary");
	await describe(creator, " Des cartes ouvertes. ", "");
	expect(await base.as(null, "select lang, summary from community_texts where community_id = 'maps' order by lang"))
		.toEqual([{ lang: "en", summary: null }, { lang: "fr", summary: "Des cartes ouvertes." }]);
});

it("lets its admins leave a page out, which stays online", async () => {
	const stray = await publish(other, "Publicité", ["Maps", "Shops"]);
	const leaveOut = (who: string, item: string) => base.as(who, "select leave_out('maps', $1)", [item]);
	await expect(leaveOut(other, page)).rejects.toThrow("error.space.manage");
	await leaveOut(creator, stray);
	await expect(leaveOut(creator, stray)).rejects.toThrow("error.item.unknown");
	expect(await base.as(null, "select communities from item_cards where id = $1", [stray])).toEqual([{ communities: ["shops"] }]);
});

it("counts what people ask for or build together", async () => {
	expect((await space(null)).efforts).toBe(0);
	const item = await publish(creator, "Relief", ["Maps"], { type: "data", isMissing: true });
	expect((await space(null)).efforts).toBe(1);
	await base.as(creator, "select mark_built($1, 'https://example.org/relief', 'data', null)", [item]);
	expect((await space(null)).efforts).toBe(1);
});

it("gives their first drawing to the communities that have none", async () => {
	await publish(creator, "Ancestors", ["Genealogy", "Citybuilders"]);
	await base.as(creator, "select set_space_backdrop('citybuilders', null, $1)", [drawing()]);
	const own = (await space(null, "citybuilders")).backdrop;
	await base.db.exec(readFileSync(join(import.meta.dirname, "../../supabase/migrations/20270101120300_first_drawings.sql"), "utf8"));
	const { backdrop } = await space(null, "genealogy");
	expect((await base.as<{ svg: string }>(null, "select space_backdrop('genealogy', $1) as svg", [backdrop]))[0]?.svg).toMatch(/^<svg .*<\/svg>$/);
	expect((await space(null, "citybuilders")).backdrop).toBe(own);
	expect(await base.as(null, "select id from space_cards where id = '3d-world-simulation'")).toEqual([]);
});
