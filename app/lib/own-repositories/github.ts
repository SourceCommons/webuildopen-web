import { z } from "zod";
import { LIMITS } from "../domain/limits";
import { githubLicense, githubSchema } from "../importer/github";
import type { OwnRepository } from "./types";
export { isGithubToken } from "../importer/github";

const repositoriesSchema = z.array(githubSchema.extend({
	full_name: z.string(), html_url: z.string(), description: z.string().nullish(), fork: z.boolean(),
	private: z.boolean(), pushed_at: z.string().nullish(),
}));

/** What a list holds at most, as in the database. */
export const MOST_REPOSITORIES = 100;

async function readPage(path: string, token: string | null, patience: number, fetcher: typeof fetch) {
	try {
		const response = await fetcher(`https://api.github.com/${path}&sort=pushed&direction=desc&per_page=${MOST_REPOSITORIES}`, {
			headers: {
				Accept: "application/vnd.github+json", "User-Agent": "webuildopen",
				...(token ? { Authorization: `Bearer ${token}` } : {}),
			},
			signal: AbortSignal.timeout(patience),
		});
		return response.ok ? repositoriesSchema.parse(await response.json()) : null;
	} catch {
		return null;
	}
}

/** Only the repository names are used. Never suggest an unrelated contribution. */
async function recentCommits(login: string | null | undefined, token: string | null, patience: number, fetcher: typeof fetch) {
	if (!login || !/^[a-zA-Z0-9-]{1,39}$/.test(login)) return [];
	try {
		const response = await fetcher(`https://api.github.com/search/commits?q=author:${login}+is:public&sort=committer-date&order=desc&per_page=20`, {
			headers: {
				Accept: "application/vnd.github+json", "User-Agent": "webuildopen",
				...(token ? { Authorization: `Bearer ${token}` } : {}),
			},
			signal: AbortSignal.timeout(patience), redirect: "error",
		});
		if (!response.ok) return [];
		const commits = z.object({ items: z.array(z.object({
			repository: z.object({ full_name: z.string(), private: z.boolean() }),
		})) }).parse(await response.json());
		return commits.items.filter(one => !one.repository.private).map(one => one.repository.full_name);
	} catch {
		return [];
	}
}

/** Prefer the person's own commits, then the latest push by anyone on the team. */
export async function readGithubRepositories(
	who: { token: string; login?: string | null } | { login: string }, patience: number, fetcher: typeof fetch = fetch,
	kept: OwnRepository[] = [],
): Promise<OwnRepository[] | null> {
	const token = "token" in who ? who.token : null;
	const [own, shared, commits] = await Promise.all([
		readPage(token ? "user/repos?visibility=public&affiliation=owner" : `users/${encodeURIComponent(who.login ?? "")}/repos?type=owner`, token, patience, fetcher),
		token ? readPage("user/repos?visibility=public&affiliation=organization_member", token, patience, fetcher) : null,
		recentCommits(who.login, token, patience, fetcher),
	]);
	if (!own) return null;
	const list: OwnRepository[] = [...own, ...(shared ?? [])]
		.filter((one) => !one.fork && !one.private)
		.map((one) => ({
			// A cut can fall inside an emoji, and half an emoji cannot be saved.
			name: one.full_name, url: one.html_url, description: (one.description ?? "").slice(0, LIMITS.summary).toWellFormed(),
			license: githubLicense(one.license), pushedAt: one.pushed_at ?? undefined,
			organization: one.owner?.type ? one.owner.type === "Organization" : undefined,
			language: one.language ?? undefined, topics: one.topics?.slice(0, 5),
		}));
	// Without a provider token the public endpoint only lists personal repositories.
	if (!shared) {
		const known = new Set(list.map(one => one.url));
		list.push(...kept.filter(one => one.organization && !known.has(one.url)));
	}
	list.sort((a, b) => (b.pushedAt ?? "").localeCompare(a.pushedAt ?? ""));
	for (const name of commits) {
		const match = list.findIndex(one => one.name === name);
		if (match < 0) continue;
		list.unshift(...list.splice(match, 1));
		break;
	}
	return list.slice(0, MOST_REPOSITORIES);
}
