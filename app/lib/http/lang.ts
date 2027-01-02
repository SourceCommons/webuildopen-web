import { isbot } from "isbot";
import { isLang, type Lang } from "../domain/types";
import { inLang } from "../i18n/paths";
import { needsSecureCookies, readCookie, writeCookie } from "../session/cookies";

/** The language chosen in the footer. Reading a page never sets it. */
export const LANG_COOKIE = "wbo_language";

/** What programs read: there, the address says everything. */
const MACHINE_PATH = /\.(md|atom|txt|xml)$/;

/**
 * The language of an answer: the one the person chose, else the one of their browser, else English.
 * "?lang=" is for whoever declares none, such as a search engine, and for what programs read.
 */
export function requestLang(request: Request): Lang {
	const url = new URL(request.url);
	const asked = url.searchParams.get("lang");
	if (isLang(asked) && MACHINE_PATH.test(url.pathname)) return asked;
	const chosen = readCookie(request.headers.get("Cookie"), LANG_COOKIE);
	if (isLang(chosen)) return chosen;
	return declaresLang(request) ? preferredLang(request.headers.get("Accept-Language")) : isLang(asked) ? asked : "en";
}

/** Browsers say which languages their reader knows. Scripts say nothing, and what a robot says is nobody's choice. */
export function declaresLang(request: Request): boolean {
	return !["", "*"].includes(request.headers.get("Accept-Language")?.trim() ?? "") && !isbot(request.headers.get("User-Agent"));
}

/** An address to redirect to, which keeps its language for whoever declares none. */
export function keepLang(request: Request, path: string): string {
	return declaresLang(request) ? path : inLang(requestLang(request), path);
}

export function languageCookie(request: Request, lang: Lang): string {
	return writeCookie(LANG_COOKIE, lang, { secure: needsSecureCookies(new URL(request.url)), maxAge: 31_536_000 });
}

/** French or English, from the order of preference sent by the browser. English for everyone else. */
export function preferredLang(acceptLanguage: string | null): Lang {
	const ranked = (acceptLanguage ?? "")
		.split(",")
		.map((part) => {
			const [tag = "", ...params] = part.trim().toLowerCase().split(";");
			const quality = params.map((param) => /^\s*q=([\d.]+)\s*$/.exec(param)?.[1]).find(Boolean);
			return { lang: tag.split("-")[0], quality: quality === undefined ? 1 : Number(quality) };
		})
		.filter(({ lang, quality }) => (lang === "fr" || lang === "en") && quality > 0)
		.toSorted((a, b) => b.quality - a.quality);
	return ranked[0]?.lang === "fr" ? "fr" : "en";
}
