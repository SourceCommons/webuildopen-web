import { type Lang, LANGS } from "../domain/types";

export const CONTACT = "contact@sourcecommons.com";

/** Where the code of the site is published. The licence asks to offer it to everyone who uses the site. */
export const SOURCE_CODE = "https://github.com/SourceCommons/webuildopen-web";

/** The first part of every address, in both languages. */
export const SEGMENTS = {
	missing: { fr: "demandes", en: "requests" },
	builds: { fr: "chantiers", en: "group-builds" },
	projects: { fr: "projets", en: "projects" },
	resources: { fr: "ressources", en: "resources" },
	standards: { fr: "standards", en: "standards" },
	people: { fr: "personnes", en: "people" },
	communities: { fr: "communautes", en: "communities" },
	add: { fr: "ajouter", en: "add" },
	search: { fr: "recherche", en: "search" },
	changes: { fr: "modifications", en: "changes" },
	news: { fr: "nouveautes", en: "news" },
	signIn: { fr: "connexion", en: "sign-in" },
	about: { fr: "a-propos", en: "about" },
	roadmap: { fr: "feuille-de-route", en: "roadmap" },
	privacy: { fr: "confidentialite", en: "privacy" },
	terms: { fr: "conditions", en: "terms" },
} as const satisfies Record<string, Record<Lang, string>>;

export function draftsPath(lang: Lang, id?: string, edit = false): string {
	const inbox = pagePath(lang, "news") + (lang === "fr" ? "/brouillons" : "/drafts");
	return id ? inbox + "?id=" + encodeURIComponent(id) + (edit ? "&edit=1" : "") : inbox;
}

export function messagesPath(lang: Lang, partner?: string, offset = 0): string {
	const inbox = `${pagePath(lang, "news")}/messages`;
	return partner ? `${inbox}?with=${encodeURIComponent(partner)}${offset ? `&offset=${offset}` : ""}` : inbox;
}

/** Former addresses, which still lead to the page. */
export const MOVED: Record<Lang, Record<string, PageKey>> = {
	fr: { espaces: "communities", manques: "missing", gens: "people", changements: "changes" },
	en: { spaces: "communities", missing: "missing" },
};

/** What follows an item's address. */
export const ITEM_SEGMENTS = {
	history: { fr: "historique", en: "history" },
	edit: { fr: "modifier", en: "edit" },
	manage: { fr: "gerer", en: "manage" },
} as const satisfies Record<string, Record<Lang, string>>;

export type PageKey = keyof typeof SEGMENTS;

/** Words no item may take as its address, whatever the language. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
	// Only legacy tab names are reserved at the root. Management is always under an item.
	...[...Object.values(SEGMENTS), ITEM_SEGMENTS.edit, ITEM_SEGMENTS.history].flatMap((names) =>
		LANGS.map((lang) => names[lang]),
	),
	...LANGS.flatMap((lang) => Object.keys(MOVED[lang])),
	...LANGS,
	"actions", "admin", "api", "assets", "auth", "demo", "drawings", "favicon.ico", "index", "new", "nouveau",
	"photos", "robots.txt", "sitemap.xml",
]);

export function homePath(lang: Lang): string {
	return `/${lang}`;
}

export function pagePath(lang: Lang, page: PageKey, query?: Record<string, string>): string {
	const search = query ? `?${new URLSearchParams(query)}` : "";
	return `/${lang}/${SEGMENTS[page][lang]}${search}`;
}

/** A community has its own public address at the root, in either language. */
export function communityPath(slug: string): string {
	return `/${encodeURIComponent(slug)}`;
}

/** Where a search engine reads a community in each language. People share the short address. */
export function communityAddresses(slug: string): Alternates {
	return { en: communityPath(slug), fr: `${communityPath(slug)}?lang=fr` };
}

export function itemPath(lang: Lang, slug: string, tab?: keyof typeof ITEM_SEGMENTS): string {
	// Older databases could assign the new directory name to an item.
	// A tilde is never part of a generated slug, so the two stay distinct.
	const prefix = slug === SEGMENTS.communities[lang] ? "~" : "";
	const base = `/${lang}/${prefix}${encodeURIComponent(slug)}`;
	return tab ? `${base}/${ITEM_SEGMENTS[tab][lang]}` : base;
}

/** What was added lately, for a feed reader: to a community, or to the whole site. */
export function feedPath(lang: Lang, community?: string): string {
	return `${community === undefined ? "/feed" : communityPath(community)}.atom?lang=${lang}`;
}

/** The same page as text, for an assistant or a script. */
export function itemTextPath(lang: Lang, slug: string): string {
	return `${itemPath(lang, slug)}.md`;
}

/** The whole site as text, at the address that assistants look for (llmstxt.org). */
export function siteTextPath(lang: Lang): string {
	return `/llms.txt${lang === "en" ? "" : `?lang=${lang}`}`;
}

/** The search as text, for an assistant that checks what exists before building. */
export function searchTextPath(lang: Lang, query: string): string {
	return `${pagePath(lang, "search")}.md?q=${encodeURIComponent(query)}`;
}

export function itemSlug(lang: Lang, segment: string): string {
	return segment === "~" + SEGMENTS.communities[lang] ? segment.slice(1) : segment;
}

/** The same page in both languages, for the language switch and hreflang. */
export type Alternates = Record<Lang, string>;

export function bothLangs(path: (lang: Lang) => string): Alternates {
	return { fr: path("fr"), en: path("en") };
}

/** Language of an address, from its first part. */
export function langFromPath(pathname: string): Lang | null {
	const first = pathname.split("/")[1];
	return first === "fr" || first === "en" ? first : null;
}

/**
 * Only lets through an address inside this site. Anything a browser could read
 * as another host ("//evil", "/\evil", "https:…") falls back.
 */
export function safeInternalPath(value: unknown, fallback: string): string {
	if (typeof value !== "string" || !/^\/(fr|en)(?=[/?#]|$)/.test(value)) return fallback;
	const hasControl = [...value].some((char) => char.charCodeAt(0) < 0x20 || char === "\\");
	if (hasControl) return fallback;
	const base = "https://internal.invalid";
	const url = new URL(value, base);
	if (url.origin !== base || !langFromPath(url.pathname)) return fallback;
	return url.pathname + url.search + url.hash;
}

/** Keep the search, filters, draft and discussion anchor across a language change. */
export function translatedPath(path: string, to: Lang): string {
	const url = new URL(path, "https://internal.invalid");
	const from = langFromPath(url.pathname);
	if (!from || from === to) return path;
	const parts = url.pathname.split("/");
	parts[1] = to;
	const page = Object.values(SEGMENTS).find((names) => names[from] === parts[2]);
	if (page) parts[2] = page[to];
	const tab = Object.values(ITEM_SEGMENTS).find((names) => names[from] === parts[3]);
	if (tab) parts[3] = tab[to];
	return parts.join("/") + url.search + url.hash;
}
