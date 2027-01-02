import { beforeAll, expect, it } from "vitest";
import { expertPage, firstId, initialQuestion, initialSettings } from "~/lib/domain/experts";
import { newItem, openDatabase } from "./database";

let base: Awaited<ReturnType<typeof openDatabase>>;
let author: string;
let editor: string;
let admin: string;
let build: string;
const run = async (who: string | null, sql: string, values: unknown[] = []) =>
	(await base.as<{ result: unknown }>(who, "select " + sql + " as result", values))[0]!.result;
const read = async (who: string | null, mode: string) => expertPage.parse(await run(who, "expert_page($1,$2)", [build, mode]));
const save = (who: string, config: unknown) => run(who, "save_expert_settings($1,$2)", [build, JSON.stringify(config)]);
const submit = (who: string | null, values = {}) => run(who, "submit_opinion($1,$2,null)", [build, JSON.stringify({
	name: "Atlas", proof: "https://example.org/atlas", version: firstId, answers: { [firstId]: ["My opinion"] }, ...values,
})]);
const review = (who: string, id: string, affiliation = false) =>
	run(who, "review_opinion($1,$2,'published',$3)", [build,id,affiliation]);

beforeAll(async () => {
	base = await openDatabase();
	author = (await base.signUp("Expert")).id;
	editor = (await base.signUp("Editor")).id;
	admin = (await base.signUp("Admin")).id;
	await base.db.query("insert into superadmins(profile_id) values($1)", [admin]);
	build = String(await run(editor,"publish($1)", [JSON.stringify({ item: newItem("Map", { type: "build", goal: "Map the town" }), maintain: true })]));
}, 60_000);

it("restricts the account directory to active superadmins", async () => {
	await expect(run(null, "account_directory()")).rejects.toThrow(/permission denied/);
	await expect(run(editor, "account_directory()")).rejects.toThrow("error.edit.not_yours");
	expect(await run(admin,"account_directory()")).toHaveLength(3);
});

it("keeps the queue and verified address private and checks the affiliation separately", async () => {
	await expect(read(author,"manage")).rejects.toThrow("error.edit.not_yours");
	await expect(submit(null)).rejects.toThrow(/permission denied/);
	await expect(save(author, initialSettings)).rejects.toThrow("error.edit.not_yours");
	await expect(submit(author, { organization:"School", email:"other@example.org" })).rejects.toThrow("expert.verify_error");
	expect(await submit(author, { organization:"School", email:"expert@example.org" })).toBe("pending");
	expect((await read(null,"public")).opinions).toHaveLength(0);
	const opinion = (await read(editor,"manage")).opinions[0]!;
	expect(opinion.email).toBe("expert@example.org");
	await expect(review(author,opinion.id,true)).rejects.toThrow("error.edit.not_yours");
	await expect(review(editor,opinion.id)).rejects.toThrow("expert.affiliation_error");
	await review(editor,opinion.id,true);
	const page = await read(null,"public");
	expect(page.opinions).toHaveLength(1);
	expect(JSON.stringify(page)).not.toContain("example.org");
});

it("checks authenticated invitations and never sends hidden or team answers with published opinions", async () => {
	const scale = crypto.randomUUID();
	const secret = crypto.randomUUID();
	const config = { ...initialSettings, open:false, targets:{ email:"other@example.org",github:"atlas",x:"" },
		questions:[initialQuestion,{ ...initialQuestion,id:scale,label:"Rate",type:"scale",options:["Low","High"],show:false,card:false,stats:true },
			{ ...initialQuestion,id:secret,label:"Internal",team:true }] };
	await save(editor,config);
	await expect(save(editor,config)).rejects.toThrow("expert.changed");
	const version = (await read(editor,"manage")).settings.version;
	await expect(submit(author,{version})).rejects.toThrow("expert.restricted");
	await base.db.query("insert into auth.identities values ($1,'github',$2)",[author,JSON.stringify({ user_name:"Atlas" })]);
	await expect(submit(author,{version})).rejects.toThrow("expert.answer_error");
	const answers = { [scale]: ["11"],[secret]:["Private"],[firstId]:["Hello"] };
	await expect(submit(author,{version, answers})).rejects.toThrow("expert.answer_error");
	answers[scale] = ["9"];
	expect(await submit(author,{version, answers, proof:"https://github.com/atlas"})).toBe("published");
	const page = await read(null,"public");
	expect(page.opinions[0]?.verified).toBe(true);
	expect(page.opinions[0]?.answers).toEqual({ [firstId]:["Hello"] });
	expect((await read(editor,"public")).opinions[0]?.answers[secret]).toEqual(["Private"]);
	expect((await read(null,"stats")).totals).toEqual([]);
	await save(editor,{...config,version,publish:true});
	expect((await read(null,"stats")).totals).toEqual([{id:scale,row:0,value:"9",count:1}]);
});

it("delivers once for multiple identities, accepts invitees in open calls and alerts managers only", async () => {
	const guest = await base.signUp("Guest");
	const second = await base.signUp("Second");
	build = String(await run(editor,"publish($1)", [{item:newItem("New map",{type:"build",goal:"A plan"}),maintain:true}]));
	await save(editor,{...initialSettings,targets:{...initialSettings.targets,language:"fr",message:"Test /experts/write",people:[
		{network:"email",identifier:"guest@example.org"}, {network:"site",identifier:guest.page},
		{network:"email",identifier:"second@example.org"}, {network:"x",identifier:"late"},
	]}});
	const version = (await read(guest.id,"write")).settings.version;
	expect(JSON.stringify(await read(null,"public"))).not.toContain("guest@");
	expect(await base.as(editor,"select body from direct_messages")).toHaveLength(2);
	const late = await base.signUp("Arrival","google");
	await run(late.id,"receive_expert_invitations()");
	expect(await base.as(late.id,"select body from direct_messages")).toHaveLength(0);
	await base.db.query("insert into auth.identities (user_id,provider,identity_data) values ($1,'x',$2)",[late.id,{preferred_username:"Late"}]);
	for (const who of [guest.id,guest.id,second.id,author,late.id,late.id]) await run(who,"receive_expert_invitations()");
	expect(await base.as(guest.id,"select body from direct_messages")).toEqual([{body:"Test /experts/write"}]);
	expect(await base.as(second.id,"select body from direct_messages")).toHaveLength(1);
	expect(await base.as(late.id,"select body from direct_messages")).toHaveLength(1);
	expect(await base.as(author,"select body from direct_messages")).toHaveLength(0);
	await run(editor,"read_news()");
	expect(await submit(guest.id,{version})).toBe("published");
	expect(await submit(author,{version})).toBe("pending");
	expect(await run(editor,"unread_news()")).toBe(2);
	expect(await base.as(editor,"select * from expert_news() n where n->>'build'=$1",[build])).toHaveLength(2);
	expect(await base.as(second.id,"select expert_news()")).toEqual([]);
	await run(editor,"read_news()");
	expect(await run(editor,"unread_news()")).toBe(0);
});

it("enforces conditional answers at the database boundary and never publishes write-ins in totals", async () => {
	build = String(await run(editor,"publish($1)", [{item:newItem("Field work",{type:"build",goal:"Research"}),maintain:true}]));
	const branch = crypto.randomUUID();
	const first = { ...initialQuestion, label:"Sources", type:"multiple", other:true, stats:true,
		options:["Maps","Books"], min:1, max:3, translated:{to:"fr",label:"Sources",options:["Cartes","Livres"],hint:"",rows:[]} };
	const second = { ...initialQuestion, id:branch, label:"Why?", team:true, rules:[
		{source:firstId,op:"is",value:"Books"}, {source:firstId,op:"other",value:""},
	], any:true };
	const region = crypto.randomUUID();
	const third = {...initialQuestion,id:region,type:"single",label:"Region",required:false,options:["City","Country"],
		rules:[{choice:"City",source:firstId,op:"is",value:"Books"}]};
	const config = {...initialSettings, language:"en", publish:true, questions:[first,second,third]};
	await expect(save(editor,{...config,questions:[first,{...third,rules:[...third.rules,...third.rules]}]})).rejects.toThrow("expert.rule_error");
	await expect(save(editor,{...config,questions:[second,first]})).rejects.toThrow("expert.rule_error");
	await save(editor,config);
	const version = (await read(author,"write")).settings.version;
	const attempt = (answers:unknown) => submit(author,{version,answers});
	await expect(attempt({[firstId]:["Maps"],[region]:["City"]})).rejects.toThrow("expert.answer_error");
	await expect(attempt({[firstId]:["Maps"],[branch]:["Hidden"]})).rejects.toThrow("expert.answer_error");
	await expect(attempt({[firstId]:["Books"]})).rejects.toThrow("expert.answer_error");
	for (const value of ["unlisted","~other:","~other:maps","~other:"+"x".repeat(161)]) {
		await expect(attempt({[firstId]:[value],[branch]:["Private"]})).rejects.toThrow("expert.answer_error");
	}
	const answers = { [firstId]:["Maps","~other:Unique source","~other:Inventory"],[branch]:["Team note"] };
	await submit(author,{version,answers,replies:{
		[firstId]:{to:"fr",values:["","Source unique","Inventaire"]},[branch]:{to:"fr",values:["Note interne"]},
	}});
	const opinion = (await read(editor,"manage")).opinions[0]!;
	const raw = (who:string|null,mode:string) => run(who,"expert_page($1,$2)",[build,mode]);
	expect(JSON.stringify(await raw(editor,"manage"))).toContain("Note interne");
	await review(editor,opinion.id);
	const page = JSON.stringify(await raw(null,"public"));
	expect(page).toContain("Source unique");
	expect(page).not.toMatch(/Team note|Note interne|rules/);
	const report = await read(null,"stats");
	expect(report.totals).toHaveLength(2);
	expect(report.totals).toContainEqual({id:firstId,row:0,value:"~other:",count:1});
	expect(JSON.stringify(report)).not.toMatch(/Unique source|Inventaire|Inventory/);
	const another = await base.signUp("Researcher");
	expect(await submit(another.id,{version,answers:{[firstId]:["Books"],[branch]:["Team"],[region]:["City"]}})).toBe("pending");
});

it("only grants the expert badge after publication and lets only superadmins assign fields", async () => {
	const person = await base.signUp("Research");
	build = String(await run(editor,"publish($1)", [{item:newItem("Research area",{type:"build",goal:"Compare"}),maintain:true}]));
	const badges = () => run(null,"(select expertise from item_cards where id=$1)",[person.page]);
	const change = (who:string|null,fr="Histoire",en="History",remove=false) =>
		run(who,"change_expertise($1,$2,$3,$4)",[person.id,fr,en,remove]);
	expect(await run(null,"(select open_call from item_cards where id=$1)",[build])).toBe(true);
	await submit(person.id);
	const entry = (await read(editor,"manage")).opinions[0]!.id;
	expect(await badges()).toBeNull();
	await expect(change(admin)).rejects.toThrow("error.edit.not_yours");
	await review(editor,entry);
	expect(await badges()).toEqual([]);
	await expect(change(null)).rejects.toThrow(/permission denied/);
	await expect(change(editor)).rejects.toThrow("error.edit.not_yours");
	await expect(change(person.id)).rejects.toThrow("error.edit.not_yours");
	await expect(change(admin,"  ")).rejects.toThrow("expert.field_error");
	await change(admin);
	await expect(change(admin,"histoire")).rejects.toThrow("expert.field_error");
	await change(admin,"Généalogie","Genealogy");
	expect(await badges()).toHaveLength(2);
	await change(admin,"Histoire","History",true);
	expect(await badges()).toEqual([{fr:"Généalogie",en:"Genealogy"}]);
	const page = JSON.stringify(await run(null,"expert_page($1,'public')",[build]));
	expect(page).toContain('"accountVerified":true');
	expect(page).not.toContain(person.id);
	expect(page).not.toContain("Genealogy");
	await base.db.query("update auth.users set banned_until=now()+interval '1 hour' where id=$1",[person.id]);
	expect(await badges()).toBeNull();
	await base.db.query("update auth.users set banned_until=null where id=$1",[person.id]);
	await run(editor,"review_opinion($1,$2,'rejected',false)",[build,entry]);
	expect(await badges()).toBeNull();
	await save(editor,{...initialSettings,open:false,targets:{...initialSettings.targets,github:"research"}});
	expect(await run(null,"(select open_call from item_cards where id=$1)",[build])).toBe(false);
});
