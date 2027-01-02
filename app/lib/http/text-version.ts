import { inLang, pagePath, RESERVED_SLUGS, SEGMENTS, siteTextPath } from "../i18n/paths";
import { requestLang } from "./lang";

/**
 * An assistant that asks for Markdown first gets the text of a page at the address of the page.
 * Null for a browser, and for a page that only exists as HTML.
 */
export function textVersion(request: Request): string | null {
	if (!/^\s*text\/markdown\b/i.test(request.headers.get("Accept") ?? "")) return null;
	const { origin, pathname, search, searchParams } = new URL(request.url);
	const lang = requestLang(request);
	const [name, ...rest] = pathname.split("/").filter(Boolean);
	if (!name) return origin + siteTextPath(lang);
	if (rest.length > 0 || name.includes(".") || (RESERVED_SLUGS.has(name) && name !== SEGMENTS.search)) return null;
	const text = `${origin}${name === SEGMENTS.search ? pagePath("search") : `/${name}`}.md${search}`;
	return searchParams.has("lang") ? text : inLang(lang, text);
}
