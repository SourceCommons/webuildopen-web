import { beforeAll, expect, it } from "vitest";
import { newItem, openDatabase } from "./database";

let base: Awaited<ReturnType<typeof openDatabase>>;
/** The author of a prompt, someone who rates it, a superadmin, and two people of whom one is an expert. */
const people = { author: "", reader: "", admin: "", expert: "", other: "" };
let project: string;

const run = async <T = unknown>(who: string | null, sql: string, values: unknown[] = []) =>
	(await base.as<{ result: T }>(who, `select ${sql} as result`, values))[0]!.result;
const entry = (more = {}) => JSON.stringify({
	audience: "everyone", lang: "en", title: "Read a parish register", body: "Transcribe this page line by line.", tags: ["Q47307"], sharesFiles: false, translated: null, ...more,
});
const write = (who: string | null, more = {}, target: string | null = null) => run<string>(who, "save_prompt($1,$2)", [target, entry(more)]);
interface Rating { id: string; by: string; expert: boolean; shown: boolean; stars: number | null }
interface Read { body: string; files: { id: string; name: string }[]; ratings: Rating[]; count: number; average: number | null }
const read = (who: string | null, id: string) => run<Read | null>(who, "read_prompt($1)", [id]);
const rate = (who: string | null, target: { prompt?: string; work?: string }, more = {}) =>
	run<string>(who, "rate($1,$2,$3)", [target.prompt ?? null, target.work ?? null, JSON.stringify({ stars: 4, body: "Clear.", lang: "en", ...more })]);
const ratingsOf = (who: string | null) => run<{ open: boolean; asksExpert: boolean; ratings: Rating[] }>(who, "item_ratings($1)", [project]);

/** What the storage of Supabase does once the whole file arrived. */
const store = async (who: string | null, prompt: string, file: string, size: number) => {
	await base.as(who, "insert into storage.objects (bucket_id, name) values ('prompt-files', $1)", [`${prompt}/${file}`]);
	await base.db.query("update storage.objects set metadata = jsonb_build_object('size', $2::bigint) where name = $1", [`${prompt}/${file}`, size]);
};
const filesSeen = async (who: string | null) =>
	(await base.as<{ name: string }>(who, "select name from storage.objects where bucket_id = 'prompt-files'")).map(({ name }) => name);

beforeAll(async () => {
	base = await openDatabase();
	for (const name of ["author", "reader", "admin", "expert", "other"] as const) people[name] = (await base.signUp(name)).id;
	await base.db.query("insert into superadmins(profile_id) values($1)", [people.admin]);
	project = await run(people.author, "publish($1)", [JSON.stringify({ item: newItem("Family tree"), maintain: true })]);
	// An expert has a published opinion on a group build, and a field that a superadmin confirmed.
	const build = await run(people.admin, "publish($1)", [JSON.stringify({ item: newItem("Registers", { type: "build", goal: "Read them all" }), maintain: true })]);
	await base.db.query(`insert into private.opinions (build_id, author, name, organization, proof, verified, questions, answers, state)
		values ($1, $2, 'Expert', '', 'https://example.org', true, '[]', '{}', 'published')`, [build, people.expert]);
	await base.db.query("insert into private.expert_fields values ($1, 'Généalogie', 'Genealogy')", [people.expert]);
}, 60_000);

it("keeps every table closed to the API", async () => {
	for (const table of ["prompts", "prompt_files", "review_calls", "ratings", "pro_accounts", "pro_requests", "author_visits"]) {
		await expect(base.as(people.admin, `select * from private.${table}`)).rejects.toThrow(/permission denied/);
	}
	await expect(run(people.reader, "private.is_pro($1)", [people.reader])).rejects.toThrow(/permission denied/);
});

it("publishes a prompt that everyone reads and rates once, except its author", async () => {
	await expect(write(null)).rejects.toThrow(/permission denied/);
	const prompt = await write(people.author);
	expect(await read(null, prompt)).toMatchObject({ body: "Transcribe this page line by line.", ratings: [], count: 0, average: null });
	await expect(rate(null, { prompt })).rejects.toThrow(/permission denied/);
	await expect(rate(people.author, { prompt })).rejects.toThrow("error.rating.own");
	await expect(rate(people.reader, { prompt }, { stars: null, body: " \n" })).rejects.toThrow("error.rating.empty");
	await expect(rate(people.reader, { prompt }, { stars: 6 })).rejects.toThrow(/violates check/);
	const first = await rate(people.reader, { prompt });
	expect(await rate(people.reader, { prompt }, { stars: 2 })).toBe(first);
	await rate(people.other, { prompt }, { stars: null });
	expect(await read(null, prompt)).toMatchObject({ count: 2, average: 2 });
	// An expert is someone like anyone else on a public prompt.
	await rate(people.expert, { prompt }, { stars: 5 });
	expect((await read(null, prompt))?.ratings.map(({ expert }) => expert)).toEqual([false, false, false]);
	await expect(run(people.other, "unrate($1)", [first])).rejects.toThrow("error.edit.not_yours");
	await run(people.reader, "unrate($1)", [first]);
	expect((await read(null, prompt))?.count).toBe(2);
	await expect(write(people.other, {}, prompt)).rejects.toThrow("error.edit.not_yours");
	await expect(run(people.other, "delete_prompt($1)", [prompt])).rejects.toThrow("error.edit.not_yours");
	expect(await run(null, "list_prompts($1,false)", [["Q47307"]])).toHaveLength(1);
	expect(await run(null, "list_prompts($1,false)", [["Q336"]])).toEqual([]);
	expect(await run(people.reader, "list_prompts(null,true)")).toEqual([]);
	expect(await run(people.author, "rating_news()->>'title'")).toBe("Read a parish register");
	expect(await run(people.author, "unread_news()")).toBe(2);
	expect(await base.as(people.reader, "select rating_news()")).toEqual([]);
	await run(people.admin, "delete_prompt($1)", [prompt]);
	expect(await read(people.author, prompt)).toBeNull();
});

it("shows a prompt meant for experts to nobody else, then only to them once its author has Pro", async () => {
	const prompt = await write(people.author, { audience: "experts" });
	// Writing one is also asking for the offer.
	expect(await run(people.author, "my_pro()")).toEqual({ expertise: "", projects: [] });
	// Once out of the list, correcting the prompt does not join again.
	await run(people.author, "leave_pro()");
	await write(people.author, { audience: "experts", body: "Corrected." }, prompt);
	expect(await run(people.author, "my_pro()")).toBeNull();
	for (const who of [null, people.reader, people.admin, people.expert]) {
		expect(await read(who, prompt)).toBeNull();
		expect(await run(who, "list_prompts(null,false)")).toEqual([]);
	}
	await expect(rate(people.expert, { prompt })).rejects.toThrow("error.item.unknown");
	await expect(run(people.admin, "delete_prompt($1)", [prompt])).rejects.toThrow("error.edit.not_yours");

	await base.db.query("insert into private.pro_accounts (person) values ($1)", [people.author]);
	for (const who of [null, people.reader, people.admin]) expect(await read(who, prompt)).toBeNull();
	expect(await read(people.expert, prompt)).not.toBeNull();
	expect(await run(people.expert, "list_prompts(null,false)")).toHaveLength(1);
	await expect(rate(people.reader, { prompt })).rejects.toThrow("error.item.unknown");
	const review = await rate(people.expert, { prompt });
	expect((await read(people.author, prompt))?.ratings).toMatchObject([{ id: review, expert: true, shown: false }]);
	// Once shared, people who have Pro read the prompt with that review. They still do not write one.
	await base.db.query("insert into private.pro_accounts (person) values ($1)", [people.other]);
	expect(await read(people.other, prompt)).toBeNull();
	await run(people.author, "share_rating($1,true)", [review]);
	expect((await read(people.other, prompt))?.ratings).toHaveLength(1);
	await expect(rate(people.other, { prompt })).rejects.toThrow("error.item.unknown");
	for (const who of [null, people.reader, people.admin]) expect(await read(who, prompt)).toBeNull();
	await base.db.query("delete from private.pro_accounts");
	expect(await read(people.expert, prompt)).toBeNull();
	expect(await read(people.other, prompt)).toBeNull();
	await run(people.author, "delete_prompt($1)", [prompt]);
});

it("refuses what the site never sends, which would break the pages of everyone", async () => {
	for (const more of [
		{ translated: { x: 1 } }, { translated: { to: "de", title: "Titel" } }, { translated: [] }, { title: `a${" ".repeat(200)}` }, { title: "\n" }, { body: "  " },
		{ body: `a${" ".repeat(9000)}` }, { lang: "xx" }, { audience: "all" }, { title: null },
	]) await expect(write(people.author, more)).rejects.toThrow(/violates|invalid input/);
	await expect(write(people.author, { tags: [null] })).rejects.toThrow("error.tags.unknown");
	const prompt = await write(people.author, { translated: { to: "fr", title: "Lire un registre" } });
	await expect(rate(people.reader, { prompt }, { translated: { to: "fr" } })).rejects.toThrow(/violates check/);
	await run(people.author, "delete_prompt($1)", [prompt]);
});

it("keeps an expert review private, then only for the people who have Pro", async () => {
	await expect(rate(people.reader, { work: project })).rejects.toThrow("error.rating.closed");
	await expect(run(people.reader, "call_reviews($1,true)", [project])).rejects.toThrow("error.edit.not_yours");
	await run(people.author, "call_reviews($1,true)", [project]);
	await expect(rate(people.author, { work: project })).rejects.toThrow("error.rating.own");
	const open = await rate(people.reader, { work: project });
	// Without Pro, an expert writes in public like anyone.
	const early = await rate(people.expert, { work: project });
	expect((await ratingsOf(null)).ratings.map(({ id, expert }) => [id, expert])).toEqual([[open, false], [early, false]]);
	await run(people.expert, "unrate($1)", [early]);

	await base.db.query("insert into private.pro_accounts (person) values ($1)", [people.author]);
	const review = await rate(people.expert, { work: project }, { stars: 1, body: "Secret remark" });
	const seenBy = async (who: string | null) => (await ratingsOf(who)).ratings.some(({ id }) => id === review);
	expect([await seenBy(people.author), await seenBy(people.expert)]).toEqual([true, true]);
	for (const who of [null, people.reader, people.admin, people.other]) expect(await seenBy(who)).toBe(false);
	expect(JSON.stringify(await ratingsOf(people.reader))).not.toContain("Secret");
	// The total that everyone reads says nothing of it either.
	expect(await run(null, "reviewed_projects()")).toEqual([{ id: project, count: 1, average: 4 }]);

	for (const who of [people.reader, people.expert, people.admin]) {
		await expect(run(who, "share_rating($1,true)", [review])).rejects.toThrow("error.edit.not_yours");
	}
	await run(people.author, "share_rating($1,true)", [review]);
	for (const who of [null, people.reader, people.admin]) expect(await seenBy(who)).toBe(false);
	await base.db.query("insert into private.pro_accounts (person) values ($1)", [people.other]);
	expect(await seenBy(people.other)).toBe(true);
	await run(people.author, "share_rating($1,false)", [review]);
	expect(await seenBy(people.other)).toBe(false);
	await expect(run(people.author, "share_rating($1,true)", [open])).rejects.toThrow("error.edit.not_yours");
	await base.db.query("delete from private.pro_accounts");

	// A public review edited once its reader was told that it is private becomes private.
	const before = await rate(people.other, { work: project });
	expect(await ratingsOf(people.expert)).toMatchObject({ asksExpert: false });
	await run(people.expert, "unrate($1)", [review]);
	const later = await rate(people.expert, { work: project }, { body: "Public" });
	await base.db.query("insert into private.pro_accounts (person) values ($1)", [people.author]);
	expect(await ratingsOf(people.expert)).toMatchObject({ asksExpert: true });
	await rate(people.expert, { work: project }, { body: "Private" });
	expect(JSON.stringify(await ratingsOf(null))).not.toContain("Private");
	await base.db.query("delete from private.pro_accounts");
	// Nor does it come back in public afterwards. A new one that was announced as private is not published either.
	await expect(rate(people.reader, { work: project }, { expert: true })).rejects.toThrow("error.rating.changed");
	await rate(people.expert, { work: project }, { body: "Still private", expert: true });
	expect(JSON.stringify(await ratingsOf(null))).not.toContain("Still");
	await run(people.expert, "unrate($1)", [later]);
	await run(people.other, "unrate($1)", [before]);

	// A superadmin closes a call, without opening one in the name of a team.
	await run(people.admin, "call_reviews($1,false)", [project]);
	await expect(run(people.admin, "call_reviews($1,true)", [project])).rejects.toThrow("error.edit.not_yours");
	await run(people.author, "call_reviews($1,true)", [project]);

	// Closing the call keeps what was written.
	await run(people.author, "call_reviews($1,false)", [project]);
	expect(await ratingsOf(null)).toMatchObject({ open: false, ratings: [{ id: open }] });
	await expect(rate(people.other, { work: project })).rejects.toThrow("error.rating.closed");
});

it("keeps files private until their author shares them, and only what really arrived", async () => {
	const prompt = await write(people.author);
	const add = (who: string, name: string, size: number, target = prompt) => run<string>(who, "open_prompt_file($1,$2,$3)", [target, name, size]);
	await expect(add(people.reader, "a.pdf", 10)).rejects.toThrow("error.edit.not_yours");
	await expect(add(people.author, "a.html", 10)).rejects.toThrow("error.files.type");
	await expect(add(people.author, "../a.pdf", 10)).rejects.toThrow("error.files.type");
	await expect(add(people.author, "a.pdf", 0)).rejects.toThrow("error.files.empty");
	const file = await add(people.author, "register.pdf", 2_000_000);
	await expect(store(people.reader, prompt, file, 2_000_000)).rejects.toThrow(/row-level security/);
	await expect(store(people.author, prompt, crypto.randomUUID(), 10)).rejects.toThrow(/row-level security/);
	await store(people.author, prompt, file, 9_000_000);
	await expect(run(people.author, "close_prompt_file($1)", [file])).rejects.toThrow("error.files.lost");
	await base.db.query("update storage.objects set metadata = '{\"size\":2000000}' where name like '%' || $1", [file]);
	expect((await read(people.author, prompt))?.files).toEqual([]);
	await run(people.author, "close_prompt_file($1)", [file]);
	// Once closed, it cannot be replaced.
	await expect(store(people.author, prompt, file, 5)).rejects.toThrow(/row-level security/);

	expect((await read(people.author, prompt))?.files).toMatchObject([{ id: file, name: "register.pdf" }]);
	expect(await filesSeen(people.author)).toEqual([`${prompt}/${file}`]);
	for (const who of [null, people.reader, people.admin, people.expert]) {
		expect((await read(who, prompt))?.files).toEqual([]);
		expect(await filesSeen(who)).toEqual([]);
	}
	await write(people.author, { sharesFiles: true }, prompt);
	expect((await read(null, prompt))?.files).toHaveLength(1);
	expect(await filesSeen(null)).toHaveLength(1);
	// Meant for experts again, the same files close with the prompt.
	await write(people.author, { sharesFiles: true, audience: "experts" }, prompt);
	for (const who of [null, people.reader, people.admin]) expect(await filesSeen(who)).toEqual([]);
	await write(people.author, { sharesFiles: true }, prompt);

	// Three files and 10 MB for everyone's prompts, ten files and 100 MB each for the others.
	await add(people.author, "b.png", 1000);
	await expect(add(people.author, "c.png", 9_000_000)).rejects.toThrow("error.files.heavy");
	await add(people.author, "c.png", 1000);
	await expect(add(people.author, "d.png", 1000)).rejects.toThrow("error.files.many");
	const second = await write(people.author);
	await expect(add(people.author, "e.png", 9_000_000, second)).rejects.toThrow("error.files.heavy");
	const large = await write(people.author, { audience: "experts" });
	await expect(add(people.author, "f.pdf", 60_000_000, large)).rejects.toThrow("error.files.one");
	await add(people.author, "f.pdf", 50_000_000, large);
	await add(people.author, "g.pdf", 50_000_000, large);
	await expect(add(people.author, "h.pdf", 10_000_000, large)).rejects.toThrow("error.files.heavy_pro");
	await expect(write(people.author, {}, large)).rejects.toThrow("error.files.heavy");

	// Nobody but the author removes a file, and what a deleted prompt leaves behind is only for a superadmin to clear.
	expect(await run(people.reader, "my_prompt_files(null)")).toEqual([]);
	await expect(run(people.author, "delete_account()")).rejects.toThrow("error.account.delete");
	await base.as(people.reader, "delete from storage.objects where bucket_id = 'prompt-files'");
	expect(await filesSeen(people.author)).toHaveLength(1);
	await run(people.admin, "delete_prompt($1)", [prompt]);
	for (const who of [null, people.author, people.reader]) expect(await filesSeen(who)).toEqual([]);
	expect(await run(people.reader, "lost_files()")).toEqual([]);
	expect(await run(people.admin, "lost_files()")).toEqual([`${prompt}/${file}`]);
	// Even a superadmin cannot open it: the right only exists while the storage deletes.
	expect(await filesSeen(people.admin)).toEqual([]);
	await base.db.query("select set_config('storage.operation', 'storage.object.delete_many', false)");
	expect(await filesSeen(people.reader)).toEqual([]);
	await base.as(people.admin, "delete from storage.objects where name = $1", [`${prompt}/${file}`]);
	await base.db.query("select set_config('storage.operation', '', false)");
	expect(await run(people.admin, "lost_files()")).toEqual([]);
});

it("counts what the storage really holds", async () => {
	const prompt = await write(people.reader);
	const file = await run<string>(people.reader, "open_prompt_file($1,'a.pdf',1)", [prompt]);
	await store(people.reader, prompt, file, 9_000_000);
	for (const name of ["drop_prompt_file", "delete_prompt"]) {
		await expect(run(people.reader, `${name}($1)`, [name === "delete_prompt" ? prompt : file])).rejects.toThrow("error.files.remove");
	}
	await expect(run(people.reader, "open_prompt_file($1,'b.pdf',2000000)", [prompt])).rejects.toThrow("error.files.heavy");
	// Nobody prepares many uploads at once.
	const many = await write(people.reader, { audience: "experts" });
	for (const name of "abcd") await run(people.reader, "open_prompt_file($1,$2,1)", [many, `${name}.txt`]);
	await expect(run(people.reader, "open_prompt_file($1,'e.txt',1)", [many])).rejects.toThrow("error.too_fast");
	await run(people.reader, "delete_prompt($1)", [many]);
	await run(people.reader, "leave_pro()");
	// Small files announced together do not let large ones in.
	const second = await run<string>(people.reader, "open_prompt_file($1,'b.pdf',1)", [prompt]);
	await base.db.query("update storage.objects set metadata = '{\"size\":10485760}' where name like $1", [`${prompt}/%`]);
	await expect(store(people.reader, prompt, second, 1)).rejects.toThrow(/row-level security/);
	await run(people.reader, "drop_prompt_file($1)", [second]);
	// Time does not make it lighter.
	await base.db.query("update private.prompt_files set created_at = now() - interval '2 days' where id = $1", [file]);
	await base.db.query("select private.retire_prompts()");
	await expect(run(people.reader, "open_prompt_file($1,'b.pdf',2000000)", [prompt])).rejects.toThrow("error.files.heavy");
	await base.db.query("update storage.objects set metadata = '{\"size\":799999000}' where name like $1", [`${prompt}/%`]);
	const other = await write(people.other);
	await expect(run(people.other, "open_prompt_file($1,'b.pdf',5000)", [other])).rejects.toThrow("error.files.full");
	await base.as(people.reader, "delete from storage.objects where name like $1", [`${prompt}/%`]);
	await run(people.reader, "drop_prompt_file($1)", [file]);
	for (const [who, one] of [[people.reader, prompt], [people.other, other]] as const) await run(who, "delete_prompt($1)", [one]);
});

it("keeps the waiting list for superadmins, without the prompts", async () => {
	await expect(run(people.reader, "request_pro('Maps',$1)", [[project]])).rejects.toThrow("error.edit.not_yours");
	await run(people.author, "request_pro('Genealogy',$1)", [[project]]);
	await run(people.author, "request_pro(null,null)");
	expect(await run(people.author, "my_pro()")).toEqual({ expertise: "Genealogy", projects: [project] });
	expect(await run(people.reader, "my_pro()")).toBeNull();
	await expect(run(people.reader, "pro_waitlist()")).rejects.toThrow("error.edit.not_yours");
	await expect(run(null, "pro_waitlist()")).rejects.toThrow(/permission denied/);
	const list = await run(people.admin, "pro_waitlist()");
	expect(list).toMatchObject([{ id: people.author, email: "author@example.org", expertise: "Genealogy", projects: [project], prompts: 1 }]);
	expect(JSON.stringify(list)).not.toContain("parish");
	await run(people.author, "leave_pro()");
	expect(await run(people.author, "my_pro()")).toBeNull();
});

it("deletes prompts after a year without a visit", async () => {
	const kept = await write(people.reader);
	const old = await write(people.other);
	await base.db.query("update private.prompts set created_at = now() - interval '2 years' where id = any($1)", [[kept, old]]);
	await base.db.query("update auth.users set last_sign_in_at = now() - interval '13 months' where id = any($1)", [[people.reader, people.other]]);
	await base.db.query("update auth.sessions set created_at = now() - interval '13 months', updated_at = now() - interval '13 months' where user_id = any($1)", [[people.reader, people.other]]);
	await base.db.query("update auth.sessions set refreshed_at = now() - interval '2 months' where user_id = $1", [people.reader]);
	await base.db.query("select private.retire_prompts()");
	expect(await read(null, kept)).not.toBeNull();
	expect(await read(null, old)).toBeNull();
	// Signing out erases the session, and not the memory of the visit.
	await base.db.query("delete from auth.sessions where user_id = $1", [people.reader]);
	await base.db.query("select private.retire_prompts()");
	expect(await read(null, kept)).not.toBeNull();
	await expect(run(people.admin, "private.retire_prompts()")).rejects.toThrow(/permission denied/);
});
