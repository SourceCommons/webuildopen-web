import { MAX_TAGS, topicsIn, topicsNamed } from "../domain/tags";
import type { Services } from "../services.server";
import { parseRepositoryAddress, readableName } from "./addresses";
import type { ImportedPage } from "./types";
import type { OwnRepository } from "../own-repositories/types";

/** A cached list can lack the description or licence. Ask for the full repository in that case. */
export async function prefill(services: Services, address: string, own: OwnRepository[]): Promise<ImportedPage | null> {
	const repo = parseRepositoryAddress(address);
	if (!repo) return null;
	const cached = own.find(one => one.url.toLowerCase() === repo.url.toLowerCase());
	const fresh = cached && (services.config.mode === "demo" || (cached.description.trim() && cached.license))
		? null : await services.importer.read(repo.url);
	const { title, summary } = services.limits;
	const topics = fresh?.topics ?? cached?.topics;
	return {
		...fresh,
		url: fresh?.url ?? repo.url,
		title: (fresh?.title || readableName(repo.name)).slice(0, title).toWellFormed(),
		summary: (fresh?.summary || cached?.description || "").slice(0, summary).toWellFormed(),
		license: fresh?.license ?? cached?.license ?? null,
		type: fresh?.type ?? repo.type,
		isExample: !cached && !!fresh?.isExample,
		organization: fresh?.organization ?? cached?.organization,
		language: fresh?.language ?? cached?.language,
		topics,
		tags: [...new Set([...topicsNamed(topics ?? []),
			...topicsIn(...topics ?? [], fresh?.title || readableName(repo.name), fresh?.summary || cached?.description)])].slice(0, MAX_TAGS),
		owner: fresh?.owner ?? (repo.host === "github" ? repo.owner : undefined),
	};
}
