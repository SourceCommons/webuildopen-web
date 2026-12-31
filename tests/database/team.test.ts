import { beforeAll, expect, it } from "vitest";
import { newItem, openDatabase } from "./database";
import type { TeamMember } from "~/lib/domain/team";

let base: Awaited<ReturnType<typeof openDatabase>>;
let owner: string, member: string, outsider: string, profile: string;

beforeAll(async () => {
	base = await openDatabase();
	owner = (await base.signUp("Ana")).id;
	({ id: member, page: profile } = await base.signUp("Eva"));
	outsider = (await base.signUp("Leo")).id;
});
async function publish(title: string) {
	const [row] = await base.as<{ publish: string }>(owner,"select publish($1::jsonb)", [JSON.stringify({ item: newItem(title), maintain: true })]);
	return row!.publish;
}
const read = async (page: string, viewer: string | null = null) =>
	(await base.as<{ team: TeamMember[] }>(viewer,"select page_team($1) team",[page]))[0]!.team;
const change = (work: string, who: string, id: string | null, op: string, source?: string, handle?: string) =>
	base.as(who,"select change_team($1,$2,$3,$4,$5)",[work,id,op,source ?? null,handle ?? null]);
const respond = (who: string, row: TeamMember) =>
	base.as(who,"select answer_team($1,true,$2,$3)",[row.id,row.role,row.visible]);

it("keeps email private, checks consent and lets a hidden maintainer transfer ownership", async () => {
	const page = await publish("Maps");
	const first = (await read(page))[0]!;
	expect(first).toMatchObject({role:"owner",visible:true});
	await expect(change(page, outsider,null,"maintainer","email","eva@example.org")).rejects.toThrow("error.edit.not_yours");
	await change(page,owner,null,"contributor","email","Eva@example.org");
	const pending = (await read(page,owner))[1]!;
	expect(pending).toMatchObject({role:"contributor",visible:true,handle:null,profile:null});
	expect(JSON.stringify(pending)).not.toContain("@");
	expect(await read(page)).toHaveLength(1);
	await expect(change(page,owner,pending.id,"owner")).rejects.toThrow("error.team.unverified");
	await expect(respond(outsider,pending)).rejects.toThrow("error.team.changed");
	await respond(member,pending);
	expect((await read(page))[1]?.profile).toBe(profile);
	await expect(change(page,member,first.id,"remove")).rejects.toThrow("error.edit.not_yours");
	await change(page,owner,pending.id,"maintainer");
	expect(await read(page)).toEqual([first]);
	for (const sql of ["select * from links where from_item=$1", "select * from item_maintainers where item_id=$1",
		"select * from revisions where item_id=$1 and verb='maintained_by'"]) expect(await base.as(null,sql,[page])).toHaveLength(1);
	await change(page,member,(await read(page,member))[0]!.id,"hide");
	expect(await read(page)).toEqual([]);
	expect(await base.as(outsider,"select managed,can_manage from item_cards where id=$1",[page])).toEqual([{managed:true,can_manage:false}]);
	await expect(base.as(outsider,"select claim($1)",[page])).rejects.toThrow("error.link.has_maintainer");
	expect(await base.as(member,"update items set license='MIT' where id=$1 returning id",[page])).toHaveLength(1);
	await change(page,member,pending.id,"owner");
	expect(await read(page)).toEqual([{...pending,id:profile,role:"owner",profile,network:null}]);
	await expect(change(page,owner,pending.id,"remove")).rejects.toThrow("error.team.changed");
	await change(page,member,(await read(page,member))[0]!.id,"contributor");
	await expect(change(page,owner,first.id,"maintainer")).rejects.toThrow("error.edit.not_yours");
	await change(page,member,(await read(page,member))[0]!.id,"remove");
	expect(await read(page,member)).toHaveLength(1);
});

it.each(["github","x"])("requires confirmed sign-in and the linked %s identity",async network=>{
	const page = await publish("Atlas " + network);
	await base.db.query("insert into auth.identities values ($1,$2,$3)",[member,network,JSON.stringify({user_name:"EVA"})]);
	await change(page,owner,null,"maintainer",network,"eva");
	const invitation = (await read(page,owner))[1]!;
	expect(invitation.visible).toBe(false);
	await base.db.query("insert into auth.identities values ($1,$2,$3)",[outsider,network,JSON.stringify({user_name:"eva"})]);
	await expect(respond(outsider,invitation)).rejects.toThrow("error.team.changed");
	for (const field of ["last_sign_in_at","email_confirmed_at"]) {
		await base.db.query("update auth.users set "+field+"=null where id=$1",[member]);
		expect(await base.as(null,"select verified from item_cards where id=$1",[profile])).toEqual([{verified:false}]);
		await expect(respond(member,invitation)).rejects.toThrow("error.team.changed");
		await base.db.query("update auth.users set "+field+"=now() where id=$1",[member]);
	}
	await change(page,owner,invitation.id,"show");
	await expect(respond(member,invitation)).rejects.toThrow("error.team.changed");
	await respond(member,{ ...invitation,visible:true });
	expect(await base.as(null,"select verified from item_cards where id=$1",[profile])).toEqual([{verified:true}]);
	expect((await read(page))[1]?.profile).toEqual(profile);
});

it("requires a second decision for a previously unknown social account", async () => {
	const page = await publish("Rivers");
	await change(page,owner,null,"maintainer","x","newname");
	const pending = (await read(page,owner))[1]!;
	await base.db.query("insert into auth.identities values ($1,'x',$2)",[outsider,JSON.stringify({user_name:"newname"})]);
	await expect(respond(outsider,pending)).rejects.toThrow("error.team.changed");
	await respond(outsider,{...pending,role:"contributor"});
	await expect(change(page,outsider,pending.id,"show")).rejects.toThrow("error.edit.not_yours");
	await change(page,owner,pending.id,"maintainer");
	await change(page,outsider,pending.id,"show");
});

it("keeps a successor or cancels pending invitations when the owner leaves",async ()=>{
	const gone = (await base.signUp("Former")).id;
	const create = async (title: string) => (await base.as<{publish:string}>(gone,"select publish($1::jsonb)", [
		JSON.stringify({item:newItem(title),maintain:true}),
	]))[0]!.publish;
	const solo = await create("Alone"), shared = await create("Shared");
	for (const page of [solo,shared]) await change(page,gone,null,"maintainer","email","eva@example.org");
	const pending = (await read(solo,gone))[1]!;
	await respond(member,(await read(shared,gone))[1]!);
	await base.db.query("delete from auth.users where id=$1",[gone]);
	await base.db.query("insert into superadmins(profile_id) values ($1)", [outsider]);
	await base.as(outsider,"select claim($1)",[solo]);
	await expect(respond(member,pending)).rejects.toThrow("error.team.changed");
	expect((await read(shared,member))[0]).toMatchObject({role:"owner",visible:false,profile});
});

it.each(["x", "github"])("a maintainer can designate another %s account before it joins", async network => {
	const page = await publish("Team " + network);
	await change(page, owner, null, "maintainer", "email", "eva@example.org");
	await respond(member, (await read(page, owner))[1]!);
	const person = await base.signUp("Future" + network);
	const handle = "future" + network;
	if (network === "x") {
		await change(page, member, null, "contributor", network, handle);
		const row = (await read(page, member)).find(m => m.handle)!;
		await change(page, member, row.id, "owner");
	} else {
		await change(page, member, null, "owner", network, handle);
	}
	const pending = (await read(page))[0]!;
	expect(await read(page)).toHaveLength(1);
	expect(pending).toMatchObject({ role: "owner", handle: "@" + handle, profile: null, visible: true });
	expect((await read(page, owner)).filter(m => m.role === "maintainer")).toHaveLength(2);
	const access = async () => (await base.as<{can_manage:boolean}>(person.id, "select can_manage from item_cards where id=$1", [page]))[0]?.can_manage;
	expect(await access()).toBe(false);
	await expect(respond(person.id, pending)).rejects.toThrow("error.team.changed");
	await base.db.query("insert into auth.identities values ($1,$2,$3)", [person.id, network, JSON.stringify({user_name:handle})]);
	await base.db.query("update auth.users set email_confirmed_at=null where id=$1", [person.id]);
	await expect(respond(person.id, pending)).rejects.toThrow("error.team.changed");
	await base.db.query("update auth.users set email_confirmed_at=now() where id=$1", [person.id]);
	expect(await access()).toBe(false);
	await expect(base.as(person.id, "select answer_team($1,null,'owner',true)", [pending.id])).rejects.toThrow("error.team.changed");
	expect(await access()).toBe(false);
	await respond(person.id, pending);
	expect(await access()).toBe(true);
	expect((await read(page))[0]).toMatchObject({ role: "owner", profile: person.page, handle: null });
	await change(page, owner, null, "contributor", "github", "a-friend");
});

it("keeps an active manager until acceptance and restores the previous owner on cancellation or refusal", async () => {
	const page = await publish("Reversible");
	const before = await read(page);
	await change(page, owner, null, "owner", "x", "waiting");
	const pending = (await read(page))[0]!;
	const previous = (await read(page, owner)).find(m => m.role === "maintainer")!;
	for (const op of ["remove","contributor"]) {
		await expect(change(page, owner, previous.id, op)).rejects.toThrow("error.team.last_manager");
	}
	await change(page, owner, pending.id, "cancel");
	expect(await read(page)).toEqual(before);
	await change(page, owner, null, "owner", "x", "waiting");
	await base.db.query("insert into auth.identities values ($1,'x',$2)", [outsider, JSON.stringify({user_name:"waiting"})]);
	await expect(respond(outsider, pending)).rejects.toThrow("error.team.changed");
	await base.as(outsider, "select answer_team($1,false,'owner',true)", [(await read(page))[0]!.id]);
	expect(await read(page)).toEqual(before);
	await change(page, owner, null, "owner", "x", "waiting");
	await change(page, owner, previous.id, "owner");
	expect(await read(page)).toEqual(before);
	await expect(change(page, owner, null, "owner", "email", "who@example.org")).rejects.toThrow("error.team.owner_handle");
	await expect(base.as(owner,"select private.change_member($1,null,'contributor','x','other')",[page])).rejects.toThrow(/permission denied/);
});

it("a superseded invitation cannot grant rights and an existing member can accept", async () => {
	const page = await publish("Superseded");
	await change(page, owner, null, "contributor", "email", "eva@example.org");
	await respond(member, (await read(page, owner))[1]!);
	await change(page, owner, null, "owner", "github", "wrong");
	const old = (await read(page)).find(m => m.role === "owner")!;
	await base.db.query("insert into auth.identities values ($1,'github',$2)", [member, JSON.stringify({user_name:"right"})]);
	await change(page, owner, null, "owner", "github", "right");
	await expect(respond(member, old)).rejects.toThrow("error.team.changed");
	await respond(member, (await read(page)).find(m => m.role === "owner")!);
	expect(await read(page)).toHaveLength(1);
	expect((await read(page))[0]).toMatchObject({ role: "owner", profile });
	expect((await read(page, member)).filter(m => m.profile === profile)).toHaveLength(1);
});

it("restores prior credits and keeps the original invitation safeguards when a transfer is undone", async () => {
	const page = await publish("Earlier credits");
	await change(page, owner, null, "contributor", "github", "previous");
	await change(page, owner, null, "maintainer", "x", "notpinned");
	const before = await read(page, owner);
	const credit = before.find(m => m.handle === "@previous")!;
	const manager = before.find(m => m.handle === "@notpinned")!;
	await base.db.query("insert into auth.identities values ($1,'x',$2)", [member, JSON.stringify({user_name:"notpinned"})]);
	await change(page, owner, credit.id, "owner");
	await change(page, owner, manager.id, "owner");
	expect(await read(page)).toContainEqual(credit);
	await change(page, owner, manager.id, "cancel");
	await expect(change(page, owner, manager.id, "cancel")).rejects.toThrow("error.team.changed");
	expect(await read(page, owner)).toEqual(before);
	await expect(respond(member, manager)).rejects.toThrow("error.team.changed");
	await respond(member, {...manager, role:"contributor"});
});

it("pins a newly known social identity and denies ambiguous handles", async () => {
	const creator = (await base.signUp("Creator")).id;
	const page = (await base.as<{publish:string}>(creator, "select publish($1::jsonb)", [
		JSON.stringify({item:newItem("Linked identity"),maintain:true}),
	]))[0]!.publish;
	await change(page, creator, null, "contributor", "github", "linked-later");
	const entry = (await read(page)).find(m => m.handle)!;
	const identity = JSON.stringify({user_name:"linked-later"});
	await base.db.query("insert into auth.identities values ($1,'github',$2)", [member, identity]);
	await change(page, creator, entry.id, "owner");
	const pending = (await read(page))[0]!;
	await base.db.query("insert into auth.identities values ($1,'github',$2)", [outsider, identity]);
	await expect(respond(member, pending)).rejects.toThrow("error.team.changed");
	await base.db.query("delete from auth.identities where user_id=$1 and provider='github' and identity_data->>'user_name'='linked-later'", [member]);
	await expect(respond(outsider, pending)).rejects.toThrow("error.team.changed");
});
