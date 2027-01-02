import { type ItemCard, isPeople, LANGS } from "~/lib/domain/types";
import { EXPERT_CALLS, HOME, inLang, itemPath, type PageKey, pagePath, promptPath } from "~/lib/i18n/paths";
import { tagPath, topicFor } from "~/lib/domain/tags";
import { matches } from "~/lib/repository/types";
import { getServices } from "~/lib/services.server";
import { isBareProfile } from "~/lib/views/item-page";
import { type ListKey, LISTS } from "~/lib/views/lists";
import type { Route } from "./+types/sitemap";

/** Their text only changes with the site itself. */
const PAGES: PageKey[] = ["prompts", "reviews", "pro", "about", "roadmap", "privacy", "terms"];

interface Entry {
	path: string;
	/** Left out when unknown: search engines stop reading dates that are not exact. */
	changed?: string;
}

function escapeXml(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
}

function urls(origin: string, { path, changed }: Entry): string {
	const links = [...LANGS, "x-default" as const].map(
		(lang) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${escapeXml(origin + inLang(lang === "x-default" ? "en" : lang, path))}"/>`,
	).join("");
	const date = changed ? `<lastmod>${changed}</lastmod>` : "";
	return LANGS.map((lang) => `<url><loc>${escapeXml(origin + inLang(lang, path))}</loc>${date}${links}</url>`).join("\n");
}

/** Every page worth finding: empty lists and bare profiles wait until they have something to say. Empty in the demo. */
export async function loader({ context }: Route.LoaderArgs) {
	const { config, origin, repository } = getServices(context);
	const entries: Entry[] = [];
	if (config.mode !== "demo") {
		const [items, changes, prompts] = await Promise.all([repository.listItems({}), repository.lastChanges(), repository.ratings.prompts().then((all) => all.filter(({ audience }) => audience === "everyone"))]);
		const people = items.filter(({ type }) => isPeople(type));
		const links = await repository.linksOf(people.map(({ id }) => id));
		const works = ({ id }: ItemCard) => links.filter(({ verb, to }) => verb === "maintained_by" && to === id).length;
		const newest = (some: ItemCard[]) => some.flatMap(({ id }) => changes.get(id) ?? []).toSorted().at(-1);

		entries.push({ path: HOME, changed: newest(items) });
		if (items.some(item=>item.openCall)) entries.push({path:EXPERT_CALLS});
		for (const key of Object.keys(LISTS) as ListKey[]) {
			const listed = items.filter((item) => matches(item, LISTS[key]));
			if (listed.length > 0) entries.push({ path: pagePath(key), changed: newest(listed) });
		}
		for (const id of new Set([...items, ...prompts].flatMap(({ tags }) => tags ?? []))) {
			const topic = topicFor(id);
			if (topic) entries.push({ path: tagPath(topic) });
		}
		for (const item of items) {
			if (isBareProfile(item, works(item))) continue;
			entries.push({ path: itemPath(item.slugs.en), changed: changes.get(item.id) });
		}
		entries.push(...prompts.map(({ id }) => ({ path: promptPath(id) })));
		entries.push(...PAGES.map((page) => ({ path: pagePath(page) })));
	}
	const body = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
		...entries.map((entry) => urls(origin, entry)),
		"</urlset>",
	].join("\n");
	return new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
