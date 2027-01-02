import { type Lang, LANGS } from "../domain/types";

export const CONTACT = "contact@sourcecommons.com";

/** Where the code of the site is published. The licence asks to offer it to everyone who uses the site. */
export const SOURCE_CODE = "https://github.com/SourceCommons/webuildopen-web";

/**
 * The first part of every address. Addresses are in English and say nothing about the language:
 * each person reads the page in their own (see app/lib/http/lang.ts).
 */
export const SEGMENTS = {
	missing: "requests",
	builds: "group-builds",
	projects: "projects",
	standards: "standards",
	people: "people",
	communities: "communities",
	add: "add",
	search: "search",
	changes: "changes",
	news: "news",
	signIn: "sign-in",
	about: "about",
	roadmap: "roadmap",
	prompts: "we-rate-your-prompts",
	reviews: "we-rate-your-projects",
	pro: "pro",
	privacy: "privacy",
	terms: "terms",
} as const;

export type PageKey = keyof typeof SEGMENTS;

/** What follows an item's address. */
export const ITEM_SEGMENTS = { history: "history", edit: "edit", manage: "manage" } as const;
export type ItemTab = keyof typeof ITEM_SEGMENTS;

/** Words of the former addresses, which all started with /fr or /en. They still lead to the page. */
export const FORMER_PAGES: Record<string, PageKey> = {
	demandes: "missing", manques: "missing", missing: "missing", chantiers: "builds", projets: "projects", ressources: "projects",
	resources: "projects", personnes: "people", gens: "people", communautes: "communities", espaces: "communities", spaces: "communities",
	ajouter: "add", recherche: "search", modifications: "changes", changements: "changes", nouveautes: "news", connexion: "signIn",
	"a-propos": "about", "feuille-de-route": "roadmap", confidentialite: "privacy", conditions: "terms",
	...Object.fromEntries(Object.entries(SEGMENTS).map(([page, segment]) => [segment, page as PageKey])),
};
export const FORMER_TABS: Record<string, ItemTab> = {
	historique: "history", modifier: "edit", gerer: "manage", history: "history", edit: "edit", manage: "manage",
};

/** Words no item may take as its address, whatever the language. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
	// Only legacy tab names are reserved at the root. Management is always under an item.
	...Object.keys(FORMER_PAGES), ...Object.keys(FORMER_TABS).filter((tab) => FORMER_TABS[tab] !== "manage"),
	...LANGS,
	"actions", "admin", "api", "assets", "auth", "demo", "drawings", "favicon.ico", "index", "new", "nouveau",
	"photos", "robots.txt", "sitemap.xml",
]);

export const HOME = "/";
export const EXPERT_CALLS = "/" + SEGMENTS.builds + "/experts";

export function pagePath(page: PageKey, query?: Record<string, string>): string {
	const search = query ? `?${new URLSearchParams(query)}` : "";
	return `/${SEGMENTS[page]}${search}`;
}

export function draftsPath(id?: string, edit = false): string {
	const inbox = pagePath("news") + "/drafts";
	return id ? inbox + "?id=" + encodeURIComponent(id) + (edit ? "&edit=1" : "") : inbox;
}

/** A prompt has no name in its address: it may be private. */
export function promptPath(id?: string, part?: "edit" | "files"): string {
	return [pagePath("prompts"), id ?? "new", part].filter(Boolean).join("/");
}

export function messagesPath(partner?: string, offset = 0): string {
	const inbox = `${pagePath("news")}/messages`;
	return partner ? `${inbox}?with=${encodeURIComponent(partner)}${offset ? `&offset=${offset}` : ""}` : inbox;
}

/**
 * The same address for someone who declares no language: a search engine, a social network or a script.
 * English goes without saying. Whoever declares a language keeps their own.
 */
export function inLang(lang: Lang, path: string): string {
	if (lang === "en") return path;
	const [, before = "", hash = ""] = /^([^#]*)(#.*)?$/.exec(path) ?? [];
	return `${before}${before.includes("?") ? "&" : "?"}lang=${lang}${hash}`;
}

export function itemPath(slug: string, tab?: ItemTab): string {
	// Older databases could assign the new directory name to an item.
	// A tilde is never part of a generated slug, so the two stay distinct.
	const base = `/${slug === SEGMENTS.communities ? "~" : ""}${encodeURIComponent(slug)}`;
	return tab ? `${base}/${ITEM_SEGMENTS[tab]}` : base;
}

/** What was added lately, for a feed reader. */
export function feedPath(lang: Lang): string {
	return `/feed.atom?lang=${lang}`;
}

/** The same page as text, for an assistant or a script. */
export function itemTextPath(lang: Lang, slug: string): string {
	return inLang(lang, `${itemPath(slug)}.md`);
}

/** The whole site as text, at the address that assistants look for (llmstxt.org). */
export function siteTextPath(lang: Lang): string {
	return inLang(lang, "/llms.txt");
}

/** The search as text, for an assistant that checks what exists before building. */
export function searchTextPath(lang: Lang, query: string): string {
	// The words come last, so that an assistant can complete the address.
	return `${inLang(lang, `${pagePath("search")}.md`)}${lang === "en" ? "?" : "&"}q=${encodeURIComponent(query)}`;
}

export function itemSlug(segment: string): string {
	return segment === "~" + SEGMENTS.communities ? segment.slice(1) : segment;
}

/** Language of a former address, from its first part. */
export function formerLang(pathname: string): Lang | null {
	const first = pathname.split("/")[1];
	return first === "fr" || first === "en" ? first : null;
}

/**
 * Only lets through an address of a page of this site. Anything a browser could read
 * as another host ("//evil", "/\\evil", "https:…") falls back.
 */
export function safeInternalPath(value: unknown, fallback: string): string {
	if (typeof value !== "string" || !/^\/(?![/\\])/.test(value)) return fallback;
	const hasControl = [...value].some((char) => char.charCodeAt(0) < 0x20 || char === "\\");
	if (hasControl) return fallback;
	const base = "https://internal.invalid";
	const url = new URL(value, base);
	// Resolving "/.//evil" would also leave two slashes in front.
	if (url.origin !== base || url.pathname.startsWith("//") || /^\/(actions|auth|api)(\/|$)/.test(url.pathname)) return fallback;
	return url.pathname + url.search + url.hash;
}
