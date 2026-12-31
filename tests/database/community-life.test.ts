import { beforeAll, describe, expect, it } from "vitest";
import { newItem, openDatabase, type Visitor } from "./database";

let base: Awaited<ReturnType<typeof openDatabase>>;
let ruth: { id: string; page: string };
let emile: { id: string; page: string };
let nora: { id: string; page: string };
let code: string;
let request: string;

const publish = async (who: Visitor, item: Record<string, unknown>) =>
	(await base.as<{ id: string }>(who, "select publish($1::jsonb) as id", [JSON.stringify({ item, maintain: true })]))[0]?.id ?? "";
const refused = async (reason: string | RegExp, who: Visitor, sql: string, values: unknown[] = []) =>
	expect(base.as(who, sql, values)).rejects.toThrow(reason);
const usesOf = (item: string, who: Visitor = null) =>
	base.as<{ profile_id: string; message_id: string | null; domain: string | null }>(
		who, "select profile_id, message_id, domain from uses_of($1)", [item],
	);
/** What the lists count, for anyone who reads them. */
const users = async (item: string) => (await base.as<{ users: number }>(null, "select users::int from item_cards where id = $1", [item]))[0]?.users;
const declare = (who: Visitor, item: string, body: string | null = null, domain: string | null = null) =>
	base.as(who, "select declare_use($1, 'fr', $2, $3)", [item, body, domain]);
const history = (item: string) =>
	base.as<{ kind: string }>(null, "select kind from revisions where item_id = $1 and author <> $2 order by id", [item, emile.id]);
/** Taking a use back waits a minute. */
const later = () => base.db.query("update private.uses set created_at = created_at - interval '2 minutes'");
const news = async (who: Visitor) =>
	(await base.as<{ item_id: string; kind: string }>(who, "select item_id, kind from my_news()")).map(({ item_id, kind }) => [item_id, kind]);

/** Gives an account the email that Google or GitHub confirmed. */
const mailbox = async (account: string, email: string, { provider = "google", verified = true, at = email } = {}) => {
	await base.db.query("update auth.users set email = $2 where id = $1", [account, email]);
	await base.db.query("delete from auth.identities where user_id = $1", [account]);
	await base.db.query("insert into auth.identities (user_id, provider, identity_data) values ($1, $2, $3)", [
		account, provider, JSON.stringify({ email: at, email_verified: verified }),
	]);
};
const myDomain = async (who: Visitor) => (await base.as<{ domain: string | null }>(who, "select my_domain() as domain"))[0]?.domain;

beforeAll(async () => {
	base = await openDatabase();
	[ruth, emile, nora] = [await base.signUp("Ruth"), await base.signUp("Émile"), await base.signUp("Nora")];
	code = await publish(emile.id, newItem("Lecteur de cartes", { type: "code", url: "https://example.org/cartes", spaces: ["Cartes"] }));
	request = await publish(emile.id, newItem("Fonds de carte libres", { type: "data", isMissing: true }));
}, 60_000);

describe("communities", () => {
	it("are joined and left under one's own name", async () => {
		await base.as(ruth.id, "insert into community_members (community_id) values ('cartes')");
		expect(await base.as(null, "select profile_id from community_members where community_id = 'cartes'")).toEqual([{ profile_id: ruth.id }]);
		expect(await base.as(null, "select members from space_cards where id = 'cartes'")).toEqual([{ members: 1 }]);
		await refused(/duplicate key/, ruth.id, "insert into community_members (community_id) values ('cartes')");
		await refused(/foreign key/, ruth.id, "insert into community_members (community_id) values ('nulle-part')");
		await refused(/row-level security/, ruth.id, "insert into community_members (community_id, profile_id) values ('cartes', $1)", [emile.id]);
		await refused(/permission denied/, null, "insert into community_members (community_id, profile_id) values ('cartes', $1)", [emile.id]);
		await refused(/permission denied/, ruth.id, "insert into community_members (community_id, created_at) values ('cartes', '2020-01-01')");
		await refused(/permission denied/, ruth.id, "update community_members set created_at = '2020-01-01'");
		await base.as(emile.id, "delete from community_members");
		expect(await base.as(null, "select 1 from community_members")).toHaveLength(1);
	});

	it("bring their new pages to the news of their members", async () => {
		expect(await news(ruth.id)).toEqual([]);
		const added = await publish(emile.id, newItem("Sentiers", { spaces: ["Cartes"] }));
		await publish(emile.id, newItem("Autre sujet"));
		expect(await news(ruth.id)).toEqual([[added, "created"]]);
		expect(await base.as(ruth.id, "select unread_news() as count")).toEqual([{ count: 1 }]);
		expect(await news(emile.id)).toEqual([]);
		expect(await news(nora.id)).toEqual([]);
		await base.as(ruth.id, "delete from community_members where community_id = 'cartes'");
		expect(await news(ruth.id)).toEqual([]);
	});
});

describe("uses and reviews", () => {
	it("are signed, and never written by the people of the page", async () => {
		await refused(/permission denied/, null, "select declare_use($1, 'fr', null, null)", [code]);
		await refused("error.use.own", emile.id, "select declare_use($1, 'fr', 'Parfait', null)", [code]);
		await refused("error.item.unknown", ruth.id, "select declare_use($1, 'fr', null, null)", [request]);
		await refused("error.item.unknown", ruth.id, "select declare_use($1, 'fr', null, null)", [emile.page]);
		await base.as(emile.id, "select change_team($1, null, 'contributor', 'github', 'nora')", [code]);
		await base.db.query("insert into auth.identities (user_id, provider, identity_data) values ($1, 'github', '{\"user_name\": \"nora\"}')", [nora.id]);
		const [invitation] = await base.as<{ id: string }>(nora.id, "select id from team_invitations()");
		await base.as(nora.id, "select answer_team($1, true, 'contributor', true)", [invitation?.id]);
		await refused("error.use.own", nora.id, "select declare_use($1, 'fr', 'Génial', null)", [code]);
		expect(await usesOf(code)).toEqual([]);
	});

	it("start with a word, then a review written like any message", async () => {
		await declare(ruth.id, code);
		expect(await usesOf(code)).toEqual([{ profile_id: ruth.id, message_id: null, domain: null }]);
		expect(await users(code)).toBe(1);
		expect((await history(code)).map((one) => one.kind)).toEqual(["use_declared"]);
		await declare(ruth.id, code, "  Nous l’utilisons chaque semaine.  ");
		const [use] = await usesOf(code);
		expect(await base.as(null, "select author, body, lang from messages join message_texts on message_id = id where id = $1", [use?.message_id]))
			.toEqual([{ author: ruth.id, body: "Nous l’utilisons chaque semaine.", lang: "fr" }]);
		expect((await history(code)).map((one) => one.kind)).toEqual(["review_added"]);
		expect(await news(emile.id)).toEqual([[code, "review_added"]]);
		await refused("error.use.reviewed", ruth.id, "select declare_use($1, 'fr', 'Encore', null)", [code]);
		expect(await usesOf(code)).toHaveLength(1);
	});

	it("are taken back without a trace", async () => {
		const [use] = await usesOf(code);
		await refused("error.use.unknown", emile.id, "select withdraw_use($1)", [code]);
		await refused("error.too_fast", ruth.id, "select withdraw_use($1)", [code]);
		await later();
		await base.as(ruth.id, "select withdraw_use($1)", [code]);
		expect(await usesOf(code)).toEqual([]);
		expect(await users(code)).toBe(0);
		expect(await base.as(null, "select 1 from messages where id = $1", [use?.message_id])).toEqual([]);
		expect(await history(code)).toEqual([]);
	});

	it("lose their review when it is hidden or deleted, and keep the use", async () => {
		await declare(ruth.id, code, "Un avis");
		const review = (await usesOf(code))[0]?.message_id;
		await base.db.query("update messages set status = 'hidden' where id = $1", [review]);
		expect(await usesOf(code)).toEqual([{ profile_id: ruth.id, message_id: null, domain: null }]);
		await refused("error.use.hidden", ruth.id, "select declare_use($1, 'fr', 'Encore', null)", [code]);
		await later();
		await base.as(ruth.id, "select withdraw_use($1)", [code]);
		expect((await base.db.query("select status from messages where id = $1", [review])).rows).toEqual([{ status: "hidden" }]);
		await declare(ruth.id, code);
		await base.db.query("delete from messages where id = $1", [review]);
		await declare(ruth.id, code, "Un autre avis");
		expect((await usesOf(code))[0]?.message_id).not.toBeNull();
	});

	it("end when the person joins the team, even out of sight", async () => {
		const other = await publish(emile.id, newItem("Boussole", { type: "code" }));
		await declare(ruth.id, other, "Très utile");
		const words = (await usesOf(other))[0]?.message_id;
		await base.db.query("insert into private.team (page, person, role, visible) values ($1, $2, 'maintainer', false)", [other, ruth.id]);
		expect(await usesOf(other)).toEqual([]);
		expect((await history(other)).map((one) => one.kind)).toEqual([]);
		expect(await base.as(null, "select 1 from messages where id = $1", [words])).toHaveLength(1);
	});
});

describe("the domain of a confirmed email", () => {
	it("comes only from Google or GitHub, for the same address, and not from a shared mailbox", async () => {
		const cases: [string, Parameters<typeof mailbox>[2], string | null][] = [
			["ruth@Montreal.example", {}, "montreal.example"],
			["ruth@mail.mcgill.example", { provider: "github" }, "mail.mcgill.example"],
			["ruth@montreal.example", { verified: false }, null],
			["ruth@montreal.example", { provider: "x" }, null],
			["ruth@montreal.example", { at: "someone@montreal.example" }, null],
			["ruth@gmail.com", {}, null],
			["ruth@yahoo.co.uk", {}, null],
			["ruth@hotmail.fr", {}, null],
			["ruth@orange.fr", {}, null],
			["ruth@proton.me", {}, null],
			["ruth@btopenworld.com", {}, null],
			['"ruth@bank.example@b"@real.example', {}, "real.example"],
			["ruth@videotron.ca", {}, null],
			["12+ruth@users.noreply.github.com", { provider: "github" }, null],
		];
		for (const [email, options, expected] of cases) {
			await mailbox(ruth.id, email, options);
			expect(await myDomain(ruth.id), email).toBe(expected);
		}
	});

	it("is shown with consent only, and while it is still true", async () => {
		await mailbox(ruth.id, "ruth@montreal.example");
		const domain = async () => (await usesOf(code))[0]?.domain;
		expect(await domain()).toBeNull();
		await declare(ruth.id, code, null, "autre.example");
		expect(await domain()).toBeNull();
		const before = await history(code);
		await declare(ruth.id, code, null, "montreal.example");
		expect(await domain()).toBe("montreal.example");
		expect(await history(code)).toEqual(before);
		await mailbox(ruth.id, "ruth@laval.example");
		expect(await domain()).toBeNull();
		await mailbox(ruth.id, "ruth@montreal.example");
		await declare(ruth.id, code);
		expect(await domain()).toBeNull();
	});

	it("cannot be asked for someone else, nor read from the table", async () => {
		await refused(/permission denied/, emile.id, "select private.confirmed_domain($1)", [ruth.id]);
		await refused(/permission denied/, null, "select my_domain()");
		await refused(/permission denied/, emile.id, "select * from private.uses");
		await refused(/permission denied/, emile.id, "insert into private.uses (item_id, profile_id) values ($1, $2)", [code, ruth.id]);
	});

	it("disappears with the account", async () => {
		await base.as(ruth.id, "insert into community_members (community_id) values ('cartes')");
		await base.as(ruth.id, "select delete_account()");
		expect(await usesOf(code)).toEqual([]);
		expect(await base.as(null, "select 1 from community_members")).toEqual([]);
		expect((await base.db.query("select 1 from private.uses")).rows).toEqual([]);
	});
});
