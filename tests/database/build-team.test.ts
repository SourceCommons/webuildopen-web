import { beforeAll, expect, it } from "vitest";
import type { TeamMember } from "~/lib/domain/team";
import { newItem, openDatabase } from "./database";

let base: Awaited<ReturnType<typeof openDatabase>>;
type Account = { id: string; page: string };
let owner: Account, helper: Account, passer: Account, admin: Account;
let build: string;

beforeAll(async () => {
	base = await openDatabase();
	[owner, helper, passer, admin] = [await base.signUp("Camille"), await base.signUp("Robin"), await base.signUp("Sacha"), await base.signUp("Émile")];
	await base.db.query("insert into superadmins(profile_id) values ($1)", [admin.id]);
	const [row] = await base.as<{ id: string }>(owner.id, "select publish($1::jsonb) as id",
		[JSON.stringify({ item: newItem("Atlas", { type: "build", goal: "Done." }), maintain: true })]);
	build = row!.id;
}, 60_000);

const team = async (viewer: string | null) => (await base.as<{ team: TeamMember[] }>(viewer, "select page_team($1) team", [build]))[0]!.team;
const invite = (who: string, network: string, handle: string, role = "contributor", page = build) =>
	base.as(who, "select change_team($1, null, $2, $3, $4)", [page, role, network, handle]);
const waiting = (who: string) => base.as<{ id: string; role: string; visible: boolean }>(who, "select * from team_invitations()");
const answer = async (who: string, accept = true) => {
	const [row] = await waiting(who);
	return base.as(who, "select answer_team($1, $2, $3, $4)", [row!.id, accept, row!.role, row!.visible]);
};
const drawing = (inside = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10"/>${inside}</svg>`;
const paint = (who: string | null, picture: string | null, previous: string | null = null, page = build) =>
	base.as(who, "select set_build_backdrop($1, $2, $3)", [page, previous, picture]);
const version = async () => (await base.as<{ version: string | null }>(null, "select build_backdrop_version($1) as version", [build]))[0]!.version;

it("invites someone who already has an account, and only the team sees it until they accept", async () => {
	await expect(invite(passer.id, "site", helper.page)).rejects.toThrow("error.edit.not_yours");
	await expect(invite(owner.id, "site", "robin")).rejects.toThrow("error.team.unknown");
	await expect(invite(owner.id, "site", build)).rejects.toThrow("error.team.unknown");
	await expect(invite(owner.id, "site", owner.page)).rejects.toThrow("error.team.member");
	await expect(invite(owner.id, "site", helper.page, "owner")).rejects.toThrow("error.team.owner_handle");
	await invite(owner.id, "site", helper.page);
	await expect(invite(owner.id, "site", helper.page)).rejects.toThrow("error.team.duplicate");
	expect((await team(owner.id)).at(-1)).toMatchObject({ network: "site", handle: "@Robin", profile: null, role: "contributor" });
	expect(await team(null)).toHaveLength(1);
	expect(await team(helper.id)).toHaveLength(1);
	expect(await waiting(passer.id)).toEqual([]);
	await answer(helper.id);
	expect((await team(null)).at(-1)).toMatchObject({ profile: helper.page, network: null, handle: null });
	await expect(invite(owner.id, "site", helper.page)).rejects.toThrow("error.team.member");
});

it("gives an invited maintainer their rights once they accept", async () => {
	await invite(owner.id, "site", passer.page, "maintainer");
	expect(await base.as(passer.id, "select can_manage from item_cards where id = $1", [build])).toEqual([{ can_manage: false }]);
	await answer(passer.id);
	expect(await base.as(passer.id, "select can_manage from item_cards where id = $1", [build])).toEqual([{ can_manage: true }]);
	await base.as(passer.id, "select change_team($1, $2, 'remove', null, null)", [build, (await team(passer.id)).find((one) => one.profile === passer.page)!.id]);
});

it("lets the team, and nobody else, change the drawing of a group build", async () => {
	await expect(paint(null, drawing())).rejects.toThrow(/permission denied/);
	await expect(paint(passer.id, drawing())).rejects.toThrow("error.edit.not_yours");
	await paint(helper.id, drawing());
	const first = await version();
	expect(await base.as(null, "select build_backdrop($1, $2) as svg", [build, first])).toEqual([{ svg: drawing() }]);
	await expect(paint(owner.id, drawing("<g/>"))).rejects.toThrow("error.image.changed");
	await paint(owner.id, drawing("<g/>"), first);
	expect(await version()).not.toBe(first);
	expect(await base.as(null, "select build_backdrop($1, $2) as svg", [build, first])).toEqual([{ svg: null }]);
	await expect(paint(admin.id, null, first)).rejects.toThrow("error.image.changed");
	await paint(admin.id, null, await version());
	expect(await version()).toBeNull();
	await expect(base.as(owner.id, "insert into private.build_backdrops(item_id, picture) values ($1, $2)", [build, drawing()])).rejects.toThrow(/permission denied/);
});

it("refuses what could run or call another address, and only draws on group builds", async () => {
	for (const inside of ["<script>1</script>", '<image href="https://example.org/a.png"/>', '<path onload="x"/>', '<path style="fill:url(https://example.org)"/>'])
		await expect(paint(owner.id, drawing(inside)), inside).rejects.toThrow("error.backdrop");
	const [row] = await base.as<{ id: string }>(owner.id, "select publish($1::jsonb) as id", [JSON.stringify({ item: newItem("Solo"), maintain: true })]);
	await expect(paint(owner.id, drawing(), null, row!.id)).rejects.toThrow("error.edit.not_yours");
});

it("suggests people only", async () => {
	const found = await base.as<{ item_id: string }>(null, "select item_id from people_suggestions('a')");
	const ids = found.map((one) => one.item_id);
	expect(ids).toContain(owner.page);
	expect(ids).not.toContain(build);
});
