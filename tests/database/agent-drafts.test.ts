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

it.each([["project", false], ["api", false], ["data", true]] as const)("publishes %s once, after edits", async (type, isMissing) => {
	const item = credited("Initial", { type, isMissing, url: isMissing ? null : "https://example.org/" + type });
	const { id } = (await base.as(null, submit, [token, item]))[0]!;
	const old = (await base.as(owner, read, [id]))[0]!;
	const edited = { ...item, title: "Edited " + type, body: "Details", spaces: ["Maps"] };
	const { revision } = (await base.as(owner, "update agent_drafts set content=$2, revision=gen_random_uuid() where id=$1 returning revision", [id, edited]))[0]!;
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
