import { createHash, randomBytes } from "node:crypto";
import { beforeAll, expect, it } from "vitest";
import { newItem, openDatabase } from "./database";

let base: Awaited<ReturnType<typeof openDatabase>>;
let owner: string;
let other: string;
const token = randomBytes(32).toString("hex");
const credited = (title: string, more = {}) => newItem(title, { ownerNetwork: "github", ownerHandle: "town-maps", ...more });
const submit = "select submit_agent_draft($1, $2) as id";
const approve = "select approve_agent_draft($1, $2, false) as id";
const read = "select id, revision from agent_drafts where id = $1";

beforeAll(async () => {
	base = await openDatabase();
	owner = (await base.signUp("Ruth")).id;
	other = (await base.signUp("Emile")).id;
	await base.db.query("insert into superadmins(profile_id) values ($1), ($2)", [owner, other]);
	await base.as(owner, "update superadmins set key_hash = $1", [createHash("sha256").update(token).digest("hex")]);
}, 60_000);

it("keeps grants, keys and submissions private, even between inboxes", async () => {
	const user = (await base.signUp("Robin")).id;
	await expect(base.as(user, "insert into superadmins(profile_id) values ($1)", [user])).rejects.toThrow(/permission denied/);
	expect(await base.as(user, "select profile_id from superadmins")).toEqual([]);
	await expect(base.as(owner, "select key_hash from superadmins")).rejects.toThrow(/permission denied/);
	await expect(base.as(null, read, [owner])).rejects.toThrow(/permission denied/);
	await expect(base.as(null, submit, [token.slice(2), credited("Unknown")])).rejects.toThrow(/insufficient.privilege/i);
	await expect(base.as(null, submit, [token, credited("Invalid", { type: "person" })])).rejects.toThrow(/check constraint/i);
	for (const bad of [newItem("Absent"), credited("Email", { ownerNetwork: "email" }), credited("Bad", { ownerHandle: "a--b" }),
		credited("Missing", { ownerHandle: null }), credited("Wrong", { ownerNetwork: "x" })]) {
		await expect(base.as(null, submit, [token, bad])).rejects.toThrow(/draft_requires_owner/);
	}
	const { id } = (await base.as(null, submit, [token, credited("Secret")]))[0]!;
	const { revision } = (await base.as(owner, read, [id]))[0]!;
	for (const visitor of [other, user]) {
		expect(await base.as(visitor, read, [id])).toEqual([]);
		expect(await base.as(visitor, "update agent_drafts set content = '{}' returning id")).toEqual([]);
		await expect(base.as(visitor, approve, [id, revision])).rejects.toThrow("error.draft.changed");
	}
	expect(await base.as(null, "select 1 from item_texts where title = 'Secret'")).toEqual([]);
	expect(await base.as(owner, read, [id])).toHaveLength(1);
});

it("keeps the assigned email private and lets only its verified owner publish the held solution once", async () => {
	const claimant = await base.signUp("Builder");
	const { id } = (await base.as(null, submit, [token, credited("Held project")]))[0]!;
	const { revision } = (await base.as(owner, read, [id]))[0]!;
	const { request } = (await base.as(owner,"select publish($1) as request", [{ item:newItem("Need", {type:"api",isMissing:true}),maintain:true }]))[0]!;
	const hold = "select hold_project($1,$2,$3,'email','builder@example.org')";
	await expect(base.as(other,hold,[id,revision,request])).rejects.toThrow("error.draft.changed");
	await base.as(owner,hold,[id,revision,request]);
	const previews = await base.as<{ preview: { id:string } }>(null, "select held_projects($1,null) as preview",[request]);
	expect(JSON.stringify(previews)).not.toContain("builder@");
	expect(previews[0]?.preview).toMatchObject({ title:"Held project",eligible:false });
	const link = [previews[0]!.preview.id];
	const claim = "select claim_project($1) as page";
	await expect(base.as(other,claim,link)).rejects.toThrow("error.draft.owner");
	await expect(base.as(owner,approve,[id,revision])).rejects.toThrow("error.draft.changed");
	const { page } = (await base.as(claimant.id,claim,link))[0]!;
	expect(await base.as(claimant.id,"select private.is_maintainer($1) as mine",[page])).toEqual([{mine:true}]);
	expect(await base.as(null,"select solutions from item_cards where id=$1",[request])).toEqual([{solutions:[page]}]);
	await expect(base.as(claimant.id,claim,link)).rejects.toThrow("error.draft.owner");
});

it.each([["project", false], ["api", false], ["data", true]] as const)("publishes %s once, after edits", async (type, isMissing) => {
	const item = credited("Initial", { type, isMissing, url: isMissing ? null : "https://example.org/" + type });
	const { id } = (await base.as(null, submit, [token, item]))[0]!;
	const old = (await base.as(owner, read, [id]))[0]!;
	const edited = { ...item, title: "Edited " + type, body: "Details", spaces: ["Maps"] };
	const { revision } = (await base.as(owner, "update agent_drafts set content=$2 where id=$1 returning revision", [id, edited]))[0]!;
	await expect(base.as(owner, approve, [id, old.revision])).rejects.toThrow("error.draft.changed");
	const { id: page } = (await base.as(owner, approve, [id, revision]))[0]!;
	expect(await base.as(null, "select title, body from item_texts where item_id=$1 and provenance='original'", [page]))
		.toEqual([{ title: edited.title, body: edited.body }]);
	expect(await base.as(null, "select page_team($1) as team", [page])).toMatchObject([
		{ team: [{ role: "owner", network: "github", visible: true, handle: "@town-maps" }] },
	]);
	expect(await base.as(owner, "select private.is_maintainer($1) as manages", [page])).toEqual([{ manages: true }]);
	expect(await base.as(owner, read, [id])).toEqual([]);
	await expect(base.as(owner, approve, [id, revision])).rejects.toThrow("error.draft.changed");
});

const image = { source: "https://example.org/maps.png", webp: "UklGRi4AAABXRUJQVlA4TCEAAAAvz8JZAAdQrIqUuf8BAEX6/58i+p/63//+97///e//SgEA" };
const reject = "select reject_agent_draft($1, $2, $3)";
const history = "select title, reason from agent_draft_refusals where id=$1";

it("applies the reviewer's tags in the same transaction as approval", async () => {
	const { id } = (await base.as(null, submit, [token, credited("Globe")]))[0]!;
	const { revision } = (await base.as(owner, read, [id]))[0]!;
	const tagged = "select approve_tagged_draft($1, $2, $3, '[]') as id";
	await expect(base.as(other, tagged, [id, revision, ["Q90"]])).rejects.toThrow("error.draft.changed");
	await expect(base.as(owner, tagged, [id, revision, ["Q90", "Q90"]])).rejects.toThrow(/check constraint/);
	const { id: page } = (await base.as(owner, tagged, [id, revision, ["Q90"]]))[0]!;
	expect(await base.as(null, "select tags from item_cards where id=$1", [page])).toEqual([{ tags: ["Q90"] }]);
});

it("shows a picture only to the recipient until they approve the exact revision", async () => {
	await expect(base.as(null, submit, [token, credited("Invalid picture", { image: { ...image, webp: "abcd" } })]))
		.rejects.toThrow(/draft_image/);
	await expect(base.as(null, submit, [token, credited("Missing", { image, type: "data", isMissing: true })]))
		.rejects.toThrow(/draft_image/);
	const { id } = (await base.as(null, submit, [token, credited("Illustrated", { image })]))[0]!;
	const { revision } = (await base.as(owner, read, [id]))[0]!;
	expect(await base.as(other, "select image_webp from agent_drafts where id=$1", [id])).toEqual([]);
	expect(await base.as(owner, "select image_webp from agent_drafts where id=$1", [id])).toEqual([{ image_webp: image.webp }]);
	expect(await base.as(null, "select item_image_version($1) as v", [id])).toEqual([{ v: null }]);
	const page = (await base.as(owner, approve, [id, revision]))[0]!.id;
	expect(await base.as(null, "select item_image($1,item_image_version($1)) as picture", [page])).toEqual([{ picture: image.webp }]);
	expect(await base.as(owner, history, [id])).toEqual([]);
});

it("requires a reason, protects history and never publishes declined work", async () => {
	const { id } = (await base.as(null, submit, [token, credited("Unwanted", { image })]))[0]!;
	const old = (await base.as(owner, read, [id]))[0]!.revision;
	await expect(base.as(owner, "delete from agent_drafts where id=$1", [id])).rejects.toThrow(/permission denied/);
	await expect(base.as(owner, "select private.decide_agent_draft($1,$2,null)", [id, old])).rejects.toThrow(/permission denied/);
	await expect(base.as(owner, "select private.finish_agent_draft($1,$2,null,$1)", [id, old])).rejects.toThrow("error.draft.changed");
	await expect(base.as(owner, "select private.finish_agent_draft($1,$2,null,null)", [id, old])).rejects.toThrow("error.draft.reason");
	const replay = await base.as(owner, "update agent_drafts set revision=$2 where id=$1 returning revision", [id, old]);
	expect(replay[0]!.revision).not.toEqual(old);
	const { revision } = (await base.as(owner,
		"update agent_drafts set image_webp=null,image_source=null where id=$1 returning revision", [id]))[0]!;
	await expect(base.as(owner, approve, [id, old])).rejects.toThrow("error.draft.changed");
	await expect(base.as(owner, reject, [id, old, "Stale"])).rejects.toThrow("error.draft.changed");
	for (const reason of [null, " \n\t ", "x".repeat(1001)]) {
		await expect(base.as(owner, reject, [id, revision, reason])).rejects.toThrow("error.draft.reason");
	}
	await expect(base.as(other, reject, [id, revision, "Wrong inbox"])).rejects.toThrow("error.draft.changed");
	await base.as(owner, reject, [id, revision, " Already covered "]);
	expect(await base.as(owner, read, [id])).toEqual([]);
	expect(await base.as(owner, history, [id])).toEqual([{ title: "Unwanted", reason: "Already covered" }]);
	expect(await base.as(other, history, [id])).toEqual([]);
	await expect(base.as(null, history, [id])).rejects.toThrow(/permission denied/);
	await expect(base.as(owner, approve, [id, revision])).rejects.toThrow("error.draft.changed");
	expect(await base.as(null, "select 1 from item_texts where title='Unwanted'")).toEqual([]);
});

it("rolls back a failed publication and respects revocation", async () => {
	const { id } = (await base.as(null, submit, [token, credited("Broken", { body: "x".repeat(4001) })]))[0]!;
	const { revision } = (await base.as(owner, read, [id]))[0]!;
	await expect(base.as(owner, approve, [id, revision])).rejects.toThrow(/check constraint/i);
	expect(await base.as(owner, read, [id])).toHaveLength(1);
	expect(await base.as(null, "select 1 from item_texts where title='Broken'")).toEqual([]);
	await base.as(owner, "update superadmins set key_hash = null");
	await expect(base.as(null, submit, [token, credited("Late")])).rejects.toThrow(/insufficient.privilege/i);
	await base.db.query("delete from auth.sessions where user_id=$1", [owner]);
	expect(await base.as(owner, read, [id])).toEqual([]);
});

it("stops all senders at 50 and accepts one more after a refusal", async () => {
	const recipient = (await base.signUp("Sky")).id;
	const key = randomBytes(32).toString("hex");
	await base.db.query("insert into superadmins(profile_id,key_hash) values ($1,$2)",
		[recipient, createHash("sha256").update(key).digest("hex")]);
	const insert = "insert into agent_drafts(recipient,content) select $1, $2 from generate_series(1,49)";
	await base.db.query(insert, [recipient, credited("Queued")]);
	const { id } = (await base.as(null, submit, [key, credited("Last")]))[0]!;
	await expect(base.as(null, submit, [key, credited("Extra")])).rejects.toThrow("error.too_fast");
	await expect(base.db.query(insert, [recipient, credited("Direct")])).rejects.toThrow("error.too_fast");
	const { revision } = (await base.as(recipient, read, [id]))[0]!;
	await base.as(recipient, reject, [id, revision, "Duplicate"]);
	expect(await base.as(null, submit, [key, credited("Next")])).toHaveLength(1);
});
