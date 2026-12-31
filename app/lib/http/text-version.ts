import { LANGS } from "../domain/types";
import { langFromPath, MOVED, RESERVED_SLUGS, SEGMENTS, siteTextPath } from "../i18n/paths";

/** Addresses under a language that no item can have. */
const NOT_ITEMS: ReadonlySet<string> = new Set(
	LANGS.flatMap((lang) => [
		...Object.entries(SEGMENTS).filter(([page]) => page !== "search").map(([, names]) => names[lang]), ...Object.keys(MOVED[lang]),
	]),
);

/**
 * An assistant that asks for Markdown first gets the text of a page at the address of the page.
 * Null for a browser, and for a page that only exists as HTML.
 */
export function textVersion(request: Request): string | null {
	if (!/^\s*text\/markdown\b/i.test(request.headers.get("Accept") ?? "")) return null;
	const { origin, pathname, search } = new URL(request.url);
	const lang = langFromPath(pathname);
	const parts = pathname.split("/").filter(Boolean);
	if (parts.length === (lang ? 1 : 0)) return origin + siteTextPath(lang ?? "en");
	const name = parts.at(-1) ?? "";
	const hasText = lang ? parts.length === 2 && !NOT_ITEMS.has(name) : parts.length === 1 && !RESERVED_SLUGS.has(name);
	return hasText && !name.includes(".") ? `${origin}/${parts.join("/")}.md${search}` : null;
}
