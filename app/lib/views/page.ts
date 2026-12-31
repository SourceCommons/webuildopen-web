import { shorten } from "../domain/text";
import { type Lang, otherLang } from "../domain/types";
import { t } from "../i18n/messages";
import { type Alternates, bothLangs, homePath } from "../i18n/paths";
import { withoutBrackets } from "./rich-text";

export interface Crumb {
	label: string;
	lang?: string | null;
	href?: string;
}

/** What every page says about itself: used by the head and the menu. */
export interface PageInfo {
	title: string;
	/** What the tab and the search results say, when the title alone says too little. */
	headTitle?: string;
	/** Language of the title, when it is not the reader's. */
	titleLang?: string | null;
	description: string;
	shareImage?: { path: string; alt: string };
	alternates: Alternates;
	/** The address to keep, when the one of the interface language is not it. */
	canonical?: string;
	/** The page in each language, when the alternates only switch the interface. */
	languages?: Alternates;
	/** Community name in the shared address, independent of the interface language. */
	communitySlug?: string;
	/** The one community a page belongs to, named in the header. */
	community?: { slug: string; href: string };
	/** The same page as Markdown. */
	text?: string;
	/** What is new here, for a feed reader. */
	feed?: string;
	/** From the site's name to this page. Empty on the front page. */
	crumbs: Crumb[];
	/** Personal or empty pages that no search engine should keep. */
	noindex?: boolean;
	/** schema.org description, only when the type is exact. */
	jsonLd?: Record<string, unknown> | null;
}

/** Search results cut what is longer. */
const HEAD_TITLE = 70;
const DESCRIPTION = 200;
const oneLine = (text: string, max: number) => shorten(withoutBrackets(text).replace(/[^\S\u00a0\u202f]+/gu, " ").trim(), max);

export function pageInfo(
	lang: Lang,
	info: Omit<PageInfo, "crumbs"> & { crumbs?: Crumb[] },
): PageInfo {
	const crumbs = info.crumbs ?? [{ label: info.title, lang: info.titleLang }];
	return {
		...info,
		headTitle: info.headTitle && oneLine(info.headTitle, HEAD_TITLE).replace(/\.$/, ""),
		description: oneLine(info.description, DESCRIPTION),
		crumbs: crumbs.length > 0 ? [{ label: t(lang, "nav.home"), href: homePath(lang) }, ...crumbs] : [],
	};
}

export function collection(origin: string, name: string, entries: { title: string; href: string }[]) {
	return {
		"@context": "https://schema.org", "@type": "CollectionPage", name,
		mainEntity: {
			"@type": "ItemList", numberOfItems: entries.length,
			itemListElement: entries.slice(0, 24).map(({ title, href }, i) => ({
				"@type": "ListItem", position: i + 1, name: title, url: origin + href,
			})),
		},
	};
}

export const HOME_ALTERNATES = bothLangs(homePath);

export function alternateOf(lang: Lang, alternates: Alternates): string {
	return alternates[otherLang(lang)];
}

/** What search engines read: the path to the page, then the page itself. */
export function structuredData({ crumbs, jsonLd }: PageInfo, address: string): Record<string, unknown>[] {
	const { origin } = new URL(address);
	const path = crumbs.length > 1 && {
		"@context": "https://schema.org",
		"@type": "BreadcrumbList",
		itemListElement: crumbs.map(({ label, href }, index) => ({
			"@type": "ListItem", position: index + 1, name: label, item: href ? origin + href : address,
		})),
	};
	return [path, jsonLd && { url: address, ...jsonLd }].filter((one) => one !== false && one !== null && one !== undefined);
}
