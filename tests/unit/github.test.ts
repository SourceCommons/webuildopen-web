import { describe, expect, it } from "vitest";
import { isGithubToken, readGithubRepositories } from "~/lib/own-repositories/github";

const repository = {
	full_name: "ruth/letters", html_url: "https://github.com/ruth/letters", description: "Read old letters", fork: false,
	private: false, license: { spdx_id: "MIT" },
};
const team = { ...repository, full_name: "team/atlas", html_url: "https://github.com/team/atlas" };
const answering = (body: unknown | ((url: string) => unknown), status = 200) => {
	const asked: { url: string; authorization: string | null }[] = [];
	const fetcher = (async (url: string, init: RequestInit) => {
		asked.push({ url, authorization: new Headers(init.headers).get("Authorization") });
		return Response.json(typeof body === "function" ? body(url) : body, { status });
	}) as unknown as typeof fetch;
	return { asked, fetcher };
};

describe("the repositories of a person", () => {
	it("are the public ones that are not copies", async () => {
		const { fetcher, asked } = answering((url: string) => url.includes("organization_member") ? [team] : [
			repository, { ...repository, full_name: "ruth/copy", fork: true }, { ...repository, private: true },
			{ ...repository, full_name: "ruth/bare", description: null, license: { spdx_id: "NOASSERTION" } },
		]);
		expect(await readGithubRepositories({ token: "gho_x" }, 1000, fetcher)).toEqual([
			{ name: "ruth/letters", url: repository.html_url, description: "Read old letters", license: "MIT" },
			{ name: "ruth/bare", url: repository.html_url, description: "", license: null },
			{ name: "team/atlas", url: team.html_url, description: "Read old letters", license: "MIT" },
		]);
		expect(asked[0]?.url).toContain("visibility=public");
		expect(asked[0]?.authorization).toBe("Bearer gho_x");
	});

	it("orders personal and organisation suggestions by push date", async () => {
		const { fetcher } = answering((url: string) => url.includes("organization_member")
			? [{ ...team, owner: { login: "team", type: "Organization" }, pushed_at: "2026-10-10", language: "Go" }]
			: [{ ...repository, pushed_at: "2026-10-01" }]);
		const found = await readGithubRepositories({ token: "gho_test" }, 1000, fetcher);
		expect(found?.[0]).toMatchObject({ name: "team/atlas", organization: true, language: "Go" });
	});

	it("suggests the last repository the person committed to before a more recent team update", async () => {
		const { fetcher, asked } = answering((url: string) => {
			if (url.includes("search/commits")) return { items: [
				{ repository: { ...repository, full_name: "elsewhere/review" } }, { repository },
			] };
			return url.includes("organization_member") ? [{ ...team, pushed_at: "2026-10-10" }] : [{ ...repository, pushed_at: "2026-10-01" }];
		});
		const found = await readGithubRepositories({ login: "ruth", token: "gho_test" }, 1000, fetcher);
		expect(asked[2]?.url).toContain("author:ruth+is:public");
		expect(found?.map(one => one.name)).toEqual(["ruth/letters", "team/atlas"]);
	});

	it("never keep half an emoji", async () => {
		const { fetcher } = answering([{ ...repository, description: `${"a".repeat(159)}🌍` }]);
		const [first] = (await readGithubRepositories({ login: "ruth" }, 1000, fetcher)) ?? [];
		expect(first?.description.isWellFormed()).toBe(true);
	});

	it("can be read without a token, and nothing breaks when GitHub refuses", async () => {
		const { fetcher, asked } = answering({ message: "rate limit" }, 403);
		expect(await readGithubRepositories({ login: "ruth/../x" }, 1000, fetcher)).toBeNull();
		expect(asked[0]).toMatchObject({ url: expect.stringContaining("users/ruth%2F..%2Fx/repos?"), authorization: null });
		expect(await readGithubRepositories({ login: "ruth" }, 1000, answering({ odd: true }).fetcher)).toBeNull();
	});

	it("never send GitHub the token of another service", () => {
		expect(isGithubToken("gho_16C7e42F292c6912E7")).toBe(true);
		for (const other of ["ya29.a0AfH6SMB", "", null, undefined, "gho_a b"]) expect(isGithubToken(other)).toBe(false);
	});
});
