import { data } from "react-router";
import { isLang, type Lang } from "../domain/types";
import { langFromPath } from "../i18n/paths";
import { readCookie } from "../session/cookies";

export const LANG_COOKIE = "wbo_lang";

/** The home page and communities have no language prefix. A language asked for in the address wins. */
export function visitorLang(request: Request): Lang {
	const asked = new URL(request.url).searchParams.get("lang");
	if (isLang(asked)) return asked;
	const chosen = readCookie(request.headers.get("Cookie"), LANG_COOKIE);
	return isLang(chosen) ? chosen : preferredLang(request.headers.get("Accept-Language"));
}

/** For pages under /fr or /en. */
export function requestLang(request: Request): Lang {
	const lang = langFromPath(new URL(request.url).pathname);
	if (!lang) throw data(null, { status: 404 });
	return lang;
}

/** French or English, from the order of preference sent by the browser. */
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
