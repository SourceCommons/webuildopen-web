import { z } from "zod";
import { githubSchema } from "./github";
import { parseRepositoryAddress } from "./addresses";

/** Bound decoded bytes even for a compressed or chunked response. */
async function bytes(response: Response, limit: number) {
	const reader = response.body?.getReader();
	if (!reader) return null;
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	let size = 0;
	try {
		while (size <= limit) {
			const { value, done } = await reader.read();
			if (done) break;
			if (size + value.length > limit) return null;
			const chunk = value.slice();
			chunks.push(chunk);
			size += chunk.length;
		}
		return size ? new Blob(chunks) : null;
	} finally { await reader.cancel(); }
}

/** GitHub's public page. Never reuse the API token for the page. */
async function publicPage(address: string, fetcher: typeof fetch, signal: AbortSignal) {
	const repo = parseRepositoryAddress(address);
	if (repo?.host !== "github") return null;
	const options = { redirect: "manual", signal, headers: { "User-Agent": "webuildopen" } } as const;
	let page = await fetcher(repo.url, options);
	if (page.status === 301) {
		const moved = parseRepositoryAddress(page.headers.get("location") ?? "");
		if (moved?.host !== "github") return null;
		page = await fetcher(moved.url, options);
	}
	return page.ok ? page : null;
}

const sidebar = z.object({
	ownerLogin: z.string().regex(/^[\w-]+$/), repoName: z.string().regex(/^[\w.-]+$/),
	repo: z.object({
		isPrivate: z.literal(false),
		license: z.object({ spdxId: z.string().nullish(), name: z.string().nullish() }).nullish(),
	}),
	isOrg: z.boolean().optional(), website: z.string().nullish(), description: z.string().nullish(),
	topics: z.array(z.object({ name: z.string() })).nullish(),
});

/** The public About panel has the original summary and the SPDX id, even when
 * the REST API is unavailable. Ignore rendered HTML, badges and boilerplate. */
export async function publicGithubDetails(address: string, fetcher: typeof fetch) {
	try {
		const page = await publicPage(address, fetcher, AbortSignal.timeout(4500));
		if (!page) return null;
		const html = await (await bytes(page, 1_500_000))?.text();
		const json = html?.match(/<script type="application\/json" data-target="react-app.embeddedData">([^<]*)<\/script>/)?.[1];
		if (!json) return null;
		const { payload } = z.object({ payload: z.object({ sidebarAbout: sidebar }) }).parse(JSON.parse(json));
		const info = payload.sidebarAbout;
		const license = info.repo.license;
		return githubSchema.parse({
			name: info.repoName, private: false, description: info.description,
			owner: { login: info.ownerLogin, type: info.isOrg ? "Organization" : "User" },
			homepage: info.website, topics: info.topics?.map(topic => topic.name),
			license: license && { spdx_id: license.spdxId, name: license.name },
		});
	} catch {
		return null;
	}
}
