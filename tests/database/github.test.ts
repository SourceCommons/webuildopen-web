import { beforeAll, describe, expect, it } from "vitest";
import { newItem, openDatabase } from "./database";

let base: Awaited<ReturnType<typeof openDatabase>>;
let ruth: { id: string; page: string };

const publish = async (title: string, url: string | null, more = {}) =>
	(await base.as<{ id: string }>(ruth.id, "select publish($1::jsonb) as id", [JSON.stringify({ item: newItem(title, { url, ...more }), maintain: true })]))[0]?.id ?? "";
const refresh = () => base.db.exec("select private.refresh_github()");
const asked = async () => (await base.db.query<{ url: string }>("select url from net.sent order by id")).rows.map(({ url }) => url);
const answer = (repository: string, status: number, said = {}) => base.db.query(
	`insert into net._http_response (id, status_code, content)
	select id, $2, $3 from net.sent where url = 'https://api.github.com/repos/' || $1 order by id desc limit 1`,
	[repository, status, JSON.stringify(said)],
);
const stars = async (item: string) => (await base.as<{ stars: number | null; pushed_at: Date | null }>(null, "select stars, pushed_at from item_cards where id = $1", [item]))[0];
const later = (time: string) => base.db.query("update private.github_requests set answered_at = answered_at - $1::interval, asked_at = asked_at - $1::interval", [time]);

beforeAll(async () => {
	base = await openDatabase();
	// What pg_net gives: a request leaves now, and its answer arrives in a table.
	await base.db.exec(`create schema net;
		create table net.sent (id bigint generated always as identity primary key, url text);
		create table net._http_response (id bigint, status_code integer, content text);
		create function net.http_get(url text, headers jsonb, timeout_milliseconds integer) returns bigint
		language sql as $$ insert into net.sent (url) values (url) returning id $$;`);
	ruth = await base.signUp("Ruth");
}, 60_000);

describe("the numbers of GitHub", () => {
	it("recognises the repositories of GitHub only", async () => {
		const name = async (url: string) => (await base.db.query<{ name: string | null }>("select private.github_repository($1) as name", [url])).rows[0]?.name;
		expect(await name("https://github.com/Ruth/Letters")).toBe("ruth/letters");
		expect(await name("https://www.github.com/ruth/letters.git")).toBe("ruth/letters");
		expect(await name("https://github.com/ruth/letters/blob/main/a.md?x=1#y")).toBe("ruth/letters");
		expect(await name("https://github.com/ruth")).toBeNull();
		expect(await name("https://gitlab.com/ruth/letters")).toBeNull();
		expect(await name("https://example.org/https://github.com/ruth/letters")).toBeNull();
	});

	it("asks once a day per repository, and shows the last answer", async () => {
		const letters = await publish("Letters", "https://github.com/Ruth/Letters");
		await publish("Same letters", "https://github.com/ruth/letters/tree/main/data", { type: "data" });
		await publish("Elsewhere", "https://gitlab.com/ruth/maps");
		await refresh();
		expect(await asked()).toEqual(["https://api.github.com/repos/ruth/letters"]);
		expect(await stars(letters)).toEqual({ stars: null, pushed_at: null });
		await answer("ruth/letters", 200, { owner: { type: "Organization" }, language: "Rust", license: { spdx_id: "MIT" }, stargazers_count: 42, pushed_at: "2026-12-29T08:00:00Z" });
		await refresh();
		expect(await stars(letters)).toEqual({ stars: 42, pushed_at: new Date("2026-12-29T08:00:00Z") });
		const info = async () => (await base.as(null, "select github_info from item_cards where id=$1", [letters]))[0];
		expect(await info()).toMatchObject({ github_info: { organization: true, language: "Rust", license: { spdx_id: "MIT" } } });
		await later("20 hours");
		await refresh();
		expect(await asked()).toHaveLength(1);
		await later("4 hours");
		await refresh();
		expect(await asked()).toHaveLength(2);

		// A refusal keeps the numbers, and the next hour asks again.
		await answer("ruth/letters", 403, { message: "rate limit" });
		await refresh();
		expect(await asked()).toHaveLength(3);
		expect((await stars(letters))?.stars).toBe(42);
		// A repository that is no longer public has none.
		await answer("ruth/letters", 404, { message: "Not Found" });
		await refresh();
		expect(await stars(letters)).toEqual({ stars: null, pushed_at: null });
		expect(await info()).toEqual({ github_info: null });
	});

	it("forgets a repository that no page shows", async () => {
		await base.db.query("update items set url = null where url like '%github.com%'");
		await refresh();
		expect((await base.db.query("select 1 from repository_stats")).rows).toEqual([]);
		expect((await base.db.query("select 1 from private.github_requests")).rows).toEqual([]);
	});

	it("is read by everyone, and written by nobody", async () => {
		for (const visitor of [null, ruth.id]) {
			await expect(base.as(visitor, "insert into repository_stats values ('a/b', 1, now())")).rejects.toThrow(/permission denied/);
			await expect(base.as(visitor, "select private.refresh_github()")).rejects.toThrow(/permission denied/);
			await expect(base.as(visitor, "select * from private.github_requests")).rejects.toThrow(/permission denied/);
		}
	});
});
