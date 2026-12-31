import { publicGithubDetails } from "./github-details.server";
import { z } from "zod";
import { LIMITS } from "../domain/limits";
import { parseRepositoryAddress, readableName } from "./addresses";
import { cleanLicense, githubLicense, githubSchema, isGithubToken, publicHomepage, readmeSummary } from "./github";
import type { ImportedPage, Importer } from "./types";

const huggingFaceSchema = z.object({ cardData: z.object({ license: z.unknown() }).nullish() });

/** Read only the beginning, including for chunked and compressed responses. */
async function introduction(response: Response) {
	const reader = response.body?.getReader();
	if (!reader) return "";
	const decoder = new TextDecoder();
	let text = "";
	try {
		while (text.length < 32_768) {
			const { done, value } = await reader.read();
			if (done) break;
			text += decoder.decode(value.subarray(0, 32_768), { stream: true });
		}
	} finally { await reader.cancel(); }
	return readmeSummary(text);
}

/** The URL from the form never sets the API host, or receives credentials. */
export function createLiveImporter(fetcher: typeof fetch = fetch, token?: unknown): Importer {
	return {
		async read(address) {
			const repository = parseRepositoryAddress(address);
			if (!repository) return null;
			const { host, owner, name, type, url } = repository;
			const page: ImportedPage = { url, type, title: readableName(name), summary: "", license: null, isExample: false };
			const signal = AbortSignal.timeout(5000);
			const headers = { "User-Agent": "webuildopen", Accept: "application/json" };
			try {
				if (host === "huggingface") {
					const kind = type === "data" ? "datasets" : type === "project" ? "spaces" : "models";
					const response = await fetcher(`https://huggingface.co/api/${kind}/${owner}/${name}`, { headers, signal });
					if (response.ok) page.license = cleanLicense(huggingFaceSchema.parse(await response.json()).cardData?.license);
					return page;
				}
				let api = `https://api.github.com/repos/${owner}/${name}`;
				const request = (path = "", raw = false) => fetcher(api + path, {
					headers: { ...headers, Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
						...(isGithubToken(token) ? { Authorization: `Bearer ${token}` } : {}) },
					signal, redirect: "manual",
				});
				let response = await request().catch(() => null);
				// GitHub redirects a renamed or transferred repository to its numeric API address.
				const location = response?.headers.get("location");
				if (response?.status === 301 && location && /^https:\/\/api\.github\.com\/repositories\/\d+$/.test(location)) {
					api = location;
					response = await request().catch(() => null);
				}
				if (response && !response.ok && ![401, 403, 429].includes(response.status) && response.status < 500) return page;
				const metadata = response?.ok ? githubSchema.safeParse(await response.json().catch(() => null)).data : null;
				const found = metadata ?? await publicGithubDetails(url, fetcher);
				if (!found || found.private || (isGithubToken(token) && found.private !== false)) return page;
				const login = found.owner?.login;
				if (login && /^[\w-]+$/.test(login) && found.name && /^[\w.-]+$/.test(found.name)) {
					page.url = `https://github.com/${login}/${found.name}`;
					page.title = readableName(found.name);
				}
				page.owner = login ?? owner;
				page.organization = found.owner?.type === "Organization";
				page.homepage = publicHomepage(found.homepage);
				page.language = found.language ?? null;
				page.topics = found.topics?.slice(0, 5);
				page.summary = found.description?.trim() ?? "";
				page.license = githubLicense(found.license);
				// The list and the repository endpoint sometimes omit these independently.
				await Promise.allSettled([
					metadata && !page.license && request("/license").then(async answer => {
						if (answer.ok) page.license = githubLicense(githubSchema.parse(await answer.json()).license);
					}),
					metadata && !page.summary && request("/readme", true).then(async answer => {
						if (answer.ok) page.summary = await introduction(answer);
					}),
				]);
				page.summary = page.summary.slice(0, LIMITS.summary).toWellFormed();
			} catch {
				// Keep the public URL and any information already recovered.
			}
			return page;
		},
	};
}
