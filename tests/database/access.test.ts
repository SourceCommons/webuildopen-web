import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { RESERVED_SLUGS } from "~/lib/i18n/paths";
import { RESERVED_SPACES } from "~/lib/domain/spaces";
import { slugify } from "~/lib/domain/text";
import { isResource, ITEM_TYPES, type ItemType, VERBS, WRITING_LANGS } from "~/lib/domain/types";
import { verbAllowed } from "~/lib/domain/links";
import { newItem, openDatabase, type Visitor } from "./database";

type Database = Awaited<ReturnType<typeof openDatabase>>;
let base: Database;
let ruth: { id: string; page: string };
let emile: { id: string; page: string };
let moderator: { id: string; page: string };
/** Ruth's project, the piece it lacks, and her message there. */
let project: string;
let piece: string;
let message: string;

const publish = async (who: Visitor, submission: object) =>
	(await base.as<{ publish: string }>(who, "select public.publish($1::jsonb)", [JSON.stringify(submission)]))[0]?.publish ?? "";

const DENIED = /permission denied/;
const FORBIDDEN = /row-level security/;

const refused = async (reason: string | RegExp, who: Visitor, sql: string, values: unknown[] = []) => {
	await expect(base.as(who, sql, values), sql).rejects.toThrow(reason);
};

const TABLES = [
	"request_tasks",
	"profiles", "moderators", "items", "item_texts", "slug_redirects", "item_maintainers", "links",
	"communities", "community_members", "community_texts", "item_communities", "messages", "message_texts", "reports", "revisions",
	"github_repositories", "direct_messages", "unread_messages", "page_counts", "reactions",
	"repository_stats", "superadmins", "agent_drafts", "agent_draft_refusals",
];

beforeAll(async () => {
	base = await openDatabase();
	[ruth, emile, moderator] = [await base.signUp("Ruth"), await base.signUp("Émile"), await base.signUp("Camille")];
	await base.db.query("insert into moderators (profile_id) values ($1)", [moderator.id]);
	project = await publish(ruth.id, {
		item: newItem("Vieux papiers"), maintain: true,
		need: { create: newItem("Registres anciens transcrits", { type: "data", isMissing: true, spaces: ["Généalogie"] }) },
	});
	const [link] = await base.as<{ to_item: string }>(null, "select to_item from links where from_item = $1 and verb = 'needs'", [project]);
	piece = link?.to_item ?? "";
	const [sent] = await base.as<{ add_message: string }>(ruth.id, "select add_message($1, 'en', 'I have 80 pages.')", [piece]);
	message = sent?.add_message ?? "";
}, 60_000);

it("publishes all request details with the original and accepts older clients", async () => {
	const details = { body: "**Maps**", already: "A list", todo: "> Explore" };
	const id = await publish(ruth.id, {
		item: newItem("Trails", { type: "data", isMissing: true, ...details }), maintain: false,
	});
	const original = (item: string) => base.as(null,
		"select body, already, todo from item_texts where item_id = $1 and provenance = 'original'", [item]);
	expect(await original(id)).toEqual([details]);
	expect(await original(piece)).toEqual([{ body: "", already: "", todo: "" }]);
});

describe("the schema", () => {
	it("protects every table with access rules", async () => {
		const { rows } = await base.db.query<{ relname: string; relrowsecurity: boolean }>(
			"select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'",
		);
		expect(rows.map((row) => row.relname).toSorted()).toEqual(TABLES.toSorted());
		expect(rows.filter((row) => !row.relrowsecurity)).toEqual([]);
	});

	it("makes views and called functions obey the rules of the visitor", async () => {
		const { rows: views } = await base.db.query(
			"select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'v' and not coalesce(reloptions @> '{security_invoker=true}', false)",
		);
		expect(views).toEqual([]);
		const { rows: functions } = await base.db.query(
			"select proname from pg_proc where pronamespace = 'public'::regnamespace and prosecdef",
		);
		expect(functions).toEqual([]);
		const { rows: open } = await base.db.query(
			"select proname from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and not coalesce(proconfig::text like '%search_path=%', false)",
		);
		expect(open).toEqual([]);
	});

	it("never stores an email in a public table, nor a name given by a provider", async () => {
		await base.signUp("someone@example.org");
		await base.signUp("Whoever", "google");
		const onX = await base.signUp("ada_x", "x");
		expect(await base.as(null, "select display_name from profiles where id = $1", [onX.id])).toEqual([{ display_name: "ada_x" }]);
		for (const table of TABLES) {
			const { rows } = await base.db.query(`select 1 from ${table} t where t::text ~ '@|Private Name|Whoever'`);
			expect(rows, table).toEqual([]);
		}
	});

	it("knows the same reserved words, languages and addresses as the site", async () => {
		const { rows } = await base.db.query<{ words: string[] }>("select private.reserved_slugs() as words");
		expect(new Set(rows[0]?.words)).toEqual(new Set(RESERVED_SLUGS));
		const { rows: spaces } = await base.db.query<{ words: string[] }>("select private.reserved_spaces() as words");
		expect(new Set(spaces[0]?.words)).toEqual(new Set(RESERVED_SPACES));
		for (const lang of WRITING_LANGS) await base.db.query("select $1::public.writing_lang", [lang]);
		for (const title of ["Lecteur d’arbres", "Œuvres & Été", "  L'ÉTÉ — 1900 ", "Größe Łódź", "Церковь слово", "a".repeat(90)]) {
			const { rows: [slug] } = await base.db.query<{ slug: string }>("select private.slugify($1) as slug", [title]);
			expect(slug?.slug, title).toBe(slugify(title));
		}
	});

	it("allows exactly the links that the site allows", async () => {
		// What exists and can be reused is a project: only requests keep these types.
		const kinds = ITEM_TYPES.map((type) => ({ type, isMissing: isResource(type) }));
		await base.db.exec("alter table links disable trigger slow_down; alter table revisions disable trigger slow_down;");
		const ids = new Map<string, string>();
		for (const side of ["from", "to"]) {
			for (const { type, isMissing } of kinds) {
				const { rows } = await base.db.query<{ id: string }>(
					"insert into items (type, is_missing) values ($1, $2) returning id", [type, isMissing],
				);
				ids.set(`${side} ${type} ${isMissing}`, rows[0]?.id ?? "");
			}
		}
		const differences: string[] = [];
		const shape = (side: string, { type, isMissing }: { type: ItemType; isMissing: boolean }) => ({
			id: ids.get(`${side} ${type} ${isMissing}`) ?? "", type, isMissing,
		});
		for (const one of kinds) for (const verb of VERBS) for (const other of kinds) {
			const [from, to] = [shape("from", one), shape("to", other)];
			const accepted = await base.db
				.query("insert into links (from_item, verb, to_item) values ($1, $2, $3)", [from.id, verb, to.id])
				.then(() => true, () => false);
			if (accepted !== verbAllowed(from, verb, to)) differences.push(`${from.type} ${verb} ${to.type}`);
		}
		expect(differences).toEqual([]);
		await base.db.query("delete from items where id = any ($1::uuid[])", [[...ids.values()]]);
		await base.db.exec("alter table links enable trigger slow_down; alter table revisions enable trigger slow_down;");
	});
});

describe("someone without an account", () => {
	it("reads what is published", async () => {
		const cards = await base.as<{ needed_by: number; communities: string[]; texts: { slug: string }[] }>(
			null, "select * from item_cards where id = $1", [piece],
		);
		expect(cards).toHaveLength(1);
		expect(cards[0]).toMatchObject({ needed_by: 1, communities: ["genealogie"] });
		expect(cards[0]?.texts.map((text) => text.slug)).toEqual(["registres-anciens-transcrits", "registres-anciens-transcrits"]);
		expect(await base.as(null, "select * from message_texts where message_id = $1", [message])).toHaveLength(1);
	});

	it("changes nothing, and reads neither reports, moderators nor accounts", async () => {
		for (const table of ["reports", "moderators"]) await refused(DENIED, null, `select * from ${table}`);
		await refused(DENIED, null, "select * from auth.users");
		for (const table of TABLES) await refused(DENIED, null, `delete from ${table}`);
		await refused(DENIED, null, "select publish('{}')");
		await refused(DENIED, null, "insert into items (type) values ('project')");
	});
});

describe("signing one's own name", () => {
	it("refuses items, links, messages and reports signed by someone else", async () => {
		await refused(FORBIDDEN, ruth.id, "insert into items (type, created_by) values ('project', $1)", [emile.id]);
		await refused(FORBIDDEN, ruth.id, "insert into links (from_item, verb, to_item, author) values ($1, 'part_of', $2, $3)", [project, piece, emile.id]);
		await refused(FORBIDDEN, ruth.id, "insert into messages (item_id, author) values ($1, $2)", [piece, emile.id]);
		await refused(FORBIDDEN, ruth.id, "insert into reports (message_id, reporter) values ($1, $2)", [message, emile.id]);
		await refused(FORBIDDEN, emile.id, "insert into message_texts (message_id, lang, provenance, body) values ($1, 'fr', 'original', 'x')", [message]);
	});

	it("keeps dates, history, roles and maintainers out of reach", async () => {
		await refused(DENIED, ruth.id, "insert into revisions (item_id, author, kind) values ($1, $2, 'created')", [piece, ruth.id]);
		await refused(DENIED, ruth.id, "update revisions set author = $1", [emile.id]);
		await refused(DENIED, ruth.id, "insert into moderators (profile_id) values ($1)", [ruth.id]);
		await refused(DENIED, moderator.id, "update moderators set profile_id = $1", [ruth.id]);
		await refused(DENIED, emile.id, "insert into item_maintainers (item_id, profile_id) values ($1, $2)", [project, emile.id]);
		await refused(DENIED, emile.id, "update profiles set display_name = 'Ruth' where id = $1", [emile.id]);
		await refused(DENIED, emile.id, "update profiles set item_id = $1", [ruth.page]);
		await refused(DENIED, ruth.id, "update item_texts set slug = 'x'");
		await refused(DENIED, ruth.id, "update item_texts set provenance = 'reviewed'");
		await refused(DENIED, ruth.id, "insert into items (type, created_at, created_by) values ('project', now(), $1)", [ruth.id]);
	});

	it("keeps the list of repositories to oneself", async () => {
		const keep = "insert into github_repositories (profile_id, repositories) values ($1, '[]')";
		await base.as(ruth.id, keep, [ruth.id]);
		await refused(FORBIDDEN, ruth.id, keep, [emile.id]);
		await refused(/check constraint/, emile.id, "insert into github_repositories (repositories) values ('{}')");
		expect(await base.as(ruth.id, "select 1 from github_repositories")).toHaveLength(1);
		expect(await base.as(emile.id, "select 1 from github_repositories")).toEqual([]);
		await refused(DENIED, null, "select 1 from github_repositories");
	});

	it("lets each person see only their own role", async () => {
		expect(await base.as(ruth.id, "select * from moderators")).toEqual([]);
		expect(await base.as(moderator.id, "select * from moderators")).toHaveLength(1);
	});
});

describe("two accounts, one register", () => {
	it("keeps the address, the licence and the deletion for maintainers", async () => {
		const change = "update items set url = 'https://example.org/x' where id = $1 returning id";
		expect(await base.as(emile.id, change, [project])).toEqual([]);
		expect(await base.as(emile.id, "delete from items where id = $1 returning id", [project])).toEqual([]);
		expect(await base.as(ruth.id, change, [project])).toHaveLength(1);
	});

	it("lets people take back their own links and messages, and nobody else's", async () => {
		const unlink = "delete from links where from_item = $1 and verb = 'part_of' returning id";
		await base.as(ruth.id, "insert into links (from_item, verb, to_item, author) values ($1, 'part_of', $2, $3)", [project, piece, ruth.id]);
		expect(await base.as(emile.id, unlink, [project])).toEqual([]);
		expect(await base.as(ruth.id, unlink, [project])).toHaveLength(1);
		const [sent] = await base.as<{ add_message: string }>(ruth.id, "select add_message($1, 'fr', 'Trop vite.')", [piece]);
		const unsay = "delete from messages where id = $1 returning id";
		expect(await base.as(emile.id, unsay, [sent?.add_message])).toEqual([]);
		expect(await base.as(ruth.id, unsay, [sent?.add_message])).toHaveLength(1);
	});

	it("keeps the text of a page for the people who look after it", async () => {
		const rewrite = "update item_texts set summary = 'Autre.' where item_id = $1 and lang = 'fr' returning lang";
		expect(await base.as(emile.id, rewrite, [project])).toEqual([]);
		expect(await base.as(ruth.id, rewrite, [project])).toHaveLength(1);
		// A page about a person is theirs, even though nobody "looks after" it.
		expect(await base.as(emile.id, rewrite, [ruth.page])).toEqual([]);
		expect(await base.as(ruth.id, rewrite, [ruth.page])).toHaveLength(1);
		expect(await base.as(moderator.id, rewrite, [project])).toHaveLength(1);
		await refused(FORBIDDEN, emile.id, "insert into links (from_item, verb, to_item, author) values ($1, 'part_of', $2, $3)", [project, piece, emile.id]);
	});

	it("lets anyone signed in improve a page nobody looks after, and keeps a revision with their name", async () => {
		const edited = await base.as<{ slug: string; provenance: string }>(
			emile.id,
			"update item_texts set title = 'Transcribed old registers', summary = 'Read by hand.' where item_id = $1 and lang = 'en' returning slug, provenance",
			[piece],
		);
		expect(edited).toEqual([{ slug: "transcribed-old-registers", provenance: "reviewed" }]);
		const [revision] = await base.as<{ author: string; after: object; before: object }>(
			null, "select author, before, after from revisions where item_id = $1 and kind = 'text_edited'", [piece],
		);
		expect(revision?.author).toBe(emile.id);
		expect(revision?.after).toMatchObject({ title: "Transcribed old registers" });
		expect(await base.as(null, "select slug from slug_redirects where item_id = $1", [piece])).toEqual([
			{ slug: "registres-anciens-transcrits" },
		]);
	});

	it("gives a free address to a name already taken or reserved", async () => {
		const slugs = [];
		for (const title of ["Vieux papiers", "Vieux Papiers !", "Ajouter"]) {
			const id = await publish(emile.id, { item: newItem(title), maintain: true });
			slugs.push((await base.as<{ slug: string }>(null, "select slug from item_texts where item_id = $1 and lang = 'fr'", [id]))[0]?.slug);
		}
		expect(slugs).toEqual(["vieux-papiers-2", "vieux-papiers-3", "ajouter-2"]);
		await expect(publish(emile.id, { item: newItem("!!!"), maintain: true })).rejects.toThrow("error.title.unreadable");
	});

	it("only lets maintainers say what a project uses or lacks", async () => {
		const link = "insert into links (from_item, verb, to_item, author) values ($1, 'needs', $2, $3)";
		await refused(FORBIDDEN, emile.id, link, [project, piece, emile.id]);
		await refused(/link_is_unique/, ruth.id, link, [project, piece, ruth.id]);
		await refused("error.link.self", ruth.id, link, [project, project, ruth.id]);
		await refused("error.link.needs", ruth.id, link, [project, ruth.page, ruth.id]);
		await refused(FORBIDDEN, ruth.id, "insert into links (from_item, verb, to_item, author, origin) values ($1, 'part_of', $2, $3, 'confirmed')", [project, piece, ruth.id]);
	});

	it("never lets anyone take over an item, nor appoint someone else", async () => {
		const maintain = "insert into links (from_item, verb, to_item, author) values ($1, 'maintained_by', $2, $3)";
		await refused(FORBIDDEN, emile.id, maintain, [project, emile.page, emile.id]);
		await refused(FORBIDDEN, emile.id, maintain, [piece, ruth.page, emile.id]);
		await refused(FORBIDDEN, emile.id, maintain, [piece, emile.page, emile.id]);
		await refused(FORBIDDEN, emile.id, "select claim($1)", [piece]);
		await refused(FORBIDDEN, emile.id, "select mark_built($1, 'https://example.org/data', 'data', null)", [piece]);
		await refused("error.link.has_maintainer", emile.id, "select claim($1)", [project]);
		await refused("error.link.maintained_by", emile.id, "select claim($1)", [ruth.page]);
	});

	it("keeps standards shared", async () => {
		const standard = await publish(emile.id, { item: newItem("GEDCOM", { type: "standard", url: "https://gedcom.io/" }), maintain: false });
		await refused(FORBIDDEN, emile.id, "select claim($1)", [standard]);
		const rewrite = "update item_texts set summary = 'Échanger des arbres.' where item_id = $1 and lang = 'fr' returning lang";
		expect(await base.as(ruth.id, rewrite, [standard])).toHaveLength(1);
	});

	it("turns a missing piece into a built one, and waits for each project to confirm", async () => {
		await base.db.query("insert into superadmins(profile_id) values ($1)", [emile.id]);
		await refused(/https_url/, emile.id, "select mark_built($1, 'http://example.org', 'data', null)", [piece]);
		await refused("error.confirm.missing", ruth.id, "select confirm_use($1, $2)", [project, piece]);
		await base.as(emile.id, "select mark_built($1, 'https://example.org/registres', 'data', null)", [piece]);
		expect(await base.as(null, "select is_missing, needed_by, used_by from item_cards where id = $1", [piece])).toEqual([
			{ is_missing: false, needed_by: 1, used_by: 0 },
		]);
		await refused("error.built.already", ruth.id, "select mark_built($1, 'https://example.org/x', 'data', null)", [piece]);
		await refused("error.link.not_yours", moderator.id, "select confirm_use($1, $2)", [project, piece]);
		await base.as(ruth.id, "select confirm_use($1, $2)", [project, piece]);
		expect(await base.as(null, "select needed_by, used_by from item_cards where id = $1", [piece])).toEqual([
			{ needed_by: 0, used_by: 1 },
		]);
		expect(await base.as(null, "select 1 from item_maintainers where item_id = $1 and profile_id = $2", [piece, emile.id])).toHaveLength(1);
	});

	it("shows a report to its author and to moderators only", async () => {
		await base.as(emile.id, "insert into reports (message_id, reporter, reason) values ($1, $2, 'Essai')", [message, emile.id]);
		expect(await base.as(ruth.id, "select * from reports")).toEqual([]);
		expect(await base.as(emile.id, "select * from reports")).toHaveLength(1);
		expect(await base.as(moderator.id, "select * from reports")).toHaveLength(1);
	});

	it("lets only moderators hide a message, which then disappears", async () => {
		const hide = "update messages set status = 'hidden' where id = $1 returning id";
		expect(await base.as(ruth.id, hide, [message])).toEqual([]);
		expect(await base.as(moderator.id, hide, [message])).toHaveLength(1);
		expect(await base.as(null, "select * from messages where id = $1", [message])).toEqual([]);
		expect(await base.as(null, "select * from message_texts where message_id = $1", [message])).toEqual([]);
	});

	it("lets only moderators hide an item, even from its maintainers", async () => {
		await refused("error.edit.not_yours", ruth.id, "update items set status = 'hidden' where id = $1", [project]);
		await base.as(moderator.id, "update items set status = 'hidden' where id = $1", [project]);
		expect(await base.as(null, "select * from item_cards where id = $1", [project])).toEqual([]);
		expect(await base.as(null, "select * from links where from_item = $1", [project])).toEqual([]);
		await refused("error.edit.not_yours", ruth.id, "update items set status = 'published' where id = $1", [project]);
		await base.as(moderator.id, "update items set status = 'published' where id = $1", [project]);
	});
});

describe("limits", () => {
	it("checks lengths and addresses again in the database", async () => {
		await expect(publish(ruth.id, { item: newItem("x".repeat(81)), maintain: true })).rejects.toThrow(/check constraint/);
		const summary = "é".repeat(320);
		const id = await publish(ruth.id, { item: newItem("Description complète", { summary }), maintain: true });
		expect(await base.as(ruth.id, "select summary from item_texts where item_id = $1 and lang = 'fr'", [id])).toEqual([{ summary }]);
		await expect(publish(ruth.id, { item: newItem("Long", { summary: summary + "x" }), maintain: true })).rejects.toThrow(/check constraint/);
		await refused(/check constraint/, ruth.id, "select add_message($1, 'fr', repeat('x', 2001))", [piece]);
		for (const url of ["http://example.org", "javascript:alert(1)", "https://user:pass@example.org/"]) {
			await expect(publish(ruth.id, { item: newItem("Adresse", { type: "data", url }), maintain: true }), url).rejects.toThrow(/https_url/);
		}
	});

	it("slows down someone who sends too much in a minute", async () => {
		const sender = await base.signUp("Sender");
		for (let count = 0; count < 9; count++) await base.as(sender.id, "select add_message($1, 'fr', 'Encore')", [piece]);
		await base.as(sender.id, "select add_message($1, 'fr', 'Dernier')", [piece]);
		await refused("error.too_fast", sender.id, "select add_message($1, 'fr', 'Trop')", [piece]);
		await base.as(ruth.id, "select add_message($1, 'fr', 'Moi aussi')", [piece]);
	});
});

describe("deleting an account", () => {
	it("requires an active session and removal of every uploaded photo", async () => {
		const person = await base.signUp("Portrait");
		await refused(DENIED, null, "select delete_account()");
		await refused(DENIED, null, "select private.delete_account()");
		const name = person.id + "/portrait.webp";
		await base.db.query("insert into storage.objects (bucket_id, name) values ('avatars', $1)", [name]);
		expect(await base.as(person.id, "select my_avatar_files() as files")).toEqual([{ files: [name] }]);
		expect(await base.as(ruth.id, "select my_avatar_files() as files")).toEqual([{ files: [] }]);
		await refused("error.account.delete", person.id, "select delete_account()");
		await base.db.query("delete from storage.objects where name = $1", [name]);
		await base.db.query("delete from auth.sessions where user_id = $1", [person.id]);
		await refused("error.signed_out", person.id, "select delete_account()");
		expect(await base.as(null, "select id from profiles where id = $1", [person.id])).toHaveLength(1);
	});

	it("removes the page and the name, keeps the rest as it was", async () => {
		const gone = await base.signUp("Passage");
		const id = await publish(gone.id, { item: newItem("Projet de passage"), maintain: true });
		await base.as(gone.id, "select add_message($1, 'fr', 'Au revoir')", [id]);
		await base.as(gone.id, "insert into links (from_item, verb, to_item, author) values ($1, 'part_of', $2, $3)", [id, project, gone.id]);
		const read = () => base.as(null, "select id, created_at from links where from_item = $1 and verb = 'part_of'", [id]);
		const history = () => base.as(null, "select id, kind, created_at from revisions where item_id = $1 and verb is distinct from 'maintained_by' order by id", [id]);
		const [links, revisions] = [await read(), await history()];
		await base.as(gone.id, "select delete_account()");
		expect((await base.db.query("select 1 from auth.users where id = $1", [gone.id])).rows).toEqual([]);
		expect((await base.db.query("select 1 from auth.sessions where user_id = $1", [gone.id])).rows).toEqual([]);
		expect(await read()).toEqual(links);
		expect(await history()).toEqual(revisions);
		expect(await base.as(null, "select 1 from items where id = $1", [gone.page])).toEqual([]);
		expect(await base.as(null, "select 1 from profiles where id = $1", [gone.id])).toEqual([]);
		expect(await base.as(null, "select author from messages where item_id = $1", [id])).toEqual([{ author: null }]);
		await refused(FORBIDDEN, ruth.id, "select claim($1)", [id]);
	});
});

describe("the script to run on the real project", () => {
	it("finds every rule in place, and leaves nothing behind", async () => {
		const script = readFileSync(join(import.meta.dirname, "../../supabase/checks/two-accounts.sql"), "utf8");
		const count = async () => (await base.db.query("select count(*) from revisions")).rows;
		const before = await count();
		const results = await base.db.exec(script);
		const checks = results.flatMap((result) => result.rows as { what?: string; result?: string }[]).filter((row) => row.what);
		expect(checks).toHaveLength(87);
		expect(checks.filter((row) => row.result !== "ok")).toEqual([]);
		expect(await count()).toEqual(before);
	});
});

describe("search", () => {
	it("ignores accents, in each language, and forgives small mistakes", async () => {
		const id = await publish(moderator.id, { item: newItem("Mémoire des métiers", { summary: "Retrouver un métier oublié." }), maintain: true });
		for (const query of ["memoire", "MÉTIER", "métiers oubliés", "memoir"]) {
			const found = await base.as<{ item_id: string }>(null, "select * from search_items($1)", [query]);
			expect(found.map((row) => row.item_id), query).toContain(id);
		}
		expect(await base.as(null, "select * from search_items('introuvable')")).toEqual([]);
		for (const odd of ["", "'", "a & b | !", "\"", "%"]) await base.as(null, "select * from search_items($1)", [odd]);
		for (const odd of ["", "le", "l'été & | !"]) await base.as(null, "select * from items_like($1)", [odd]);
		const [same] = await base.as<{ item_id: string }>(null, "select * from items_at('https://www.example.org/registres/')");
		expect(same?.item_id).toBe(piece);
	});
});
