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
