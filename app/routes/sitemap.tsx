import { type ItemCard, isPeople, LANGS } from "~/lib/domain/types";
import {
	type Alternates, bothLangs, communityAddresses, homePath, itemPath, type PageKey, pagePath,
} from "~/lib/i18n/paths";
import { tagById, tagPath } from "~/lib/domain/tags";
import { isCommunity } from "~/lib/domain/spaces";
import { matches } from "~/lib/repository/types";
import { getServices } from "~/lib/services.server";
import { isBareProfile } from "~/lib/views/item-page";
import { type ListKey, LISTS } from "~/lib/views/lists";
import type { Route } from "./+types/sitemap";

/** Their text only changes with the site itself. */
const PAGES: PageKey[] = ["about", "roadmap", "privacy", "terms"];

interface Entry {
	addresses: Alternates;
	/** Left out when unknown: search engines stop reading dates that are not exact. */
	changed?: string;
}

function escapeXml(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
}

function urls(origin: string, { addresses, changed }: Entry): string {
	const links = [...LANGS, "x-default" as const].map(
		(lang) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${escapeXml(origin + addresses[lang === "x-default" ? "en" : lang])}"/>`,
	).join("");
	const date = changed ? `<lastmod>${changed}</lastmod>` : "";
	return LANGS.map((lang) => `<url><loc>${escapeXml(origin + addresses[lang])}</loc>${date}${links}</url>`).join("\n");
}

/** Every page worth finding: empty lists and bare profiles wait until they have something to say. Empty in the demo. */
export async function loader({ context }: Route.LoaderArgs) {
	const { config, origin, repository } = getServices(context);
	const entries: Entry[] = [];
	if (config.mode !== "demo") {
		const [items, spaces, changes] = await Promise.all([repository.listItems({}), repository.spaces(), repository.lastChanges()]);
		const people = items.filter(({ type }) => isPeople(type));
		const links = await repository.linksOf(people.map(({ id }) => id));
		const works = ({ id }: ItemCard) => links.filter(({ verb, to }) => verb === "maintained_by" && to === id).length;
		const newest = (some: ItemCard[]) => some.flatMap(({ id }) => changes.get(id) ?? []).toSorted().at(-1);

		entries.push({ addresses: bothLangs(homePath), changed: newest(items) });
		for (const key of Object.keys(LISTS) as ListKey[]) {
			const listed = items.filter((item) => matches(item, LISTS[key]));
			if (listed.length > 0) entries.push({ addresses: bothLangs((lang) => pagePath(lang, key)), changed: newest(listed) });
		}
		entries.push({ addresses: bothLangs((lang) => pagePath(lang, "communities")), changed: newest(items.filter((item) => item.spaces.length > 0)) });
		for (const { id, slugs } of spaces.filter(isCommunity)) {
			entries.push({ addresses: communityAddresses(slugs.en), changed: newest(items.filter((item) => item.spaces.includes(id))) });
		}
		for (const id of new Set(items.flatMap(item => item.tags ?? []))) {
			const tag = tagById.get(id) ?? items.find(item => item.tags?.includes(id))?.tagDetails?.find(one => one.id === id);
			if (tag) entries.push({ addresses: bothLangs(lang => tagPath(lang, tag)) });
		}
		for (const item of items) {
			if (isBareProfile(item, works(item))) continue;
			entries.push({ addresses: bothLangs((lang) => itemPath(lang, item.slugs[lang])), changed: changes.get(item.id) });
		}
		entries.push(...PAGES.map((page) => ({ addresses: bothLangs((lang) => pagePath(lang, page)) })));
	}
	const body = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
		...entries.map((entry) => urls(origin, entry)),
		"</urlset>",
	].join("\n");
	return new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
