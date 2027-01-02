import en from "~/content/ui.en.json";
import fr from "~/content/ui.fr.json";
import { openSourceLicense } from "../domain/licenses";
import type { Lang, WritingLang } from "../domain/types";

export type MessageKey = keyof typeof fr & keyof typeof en;
export type Params = Record<string, string | number>;

const MESSAGES: Record<Lang, Record<MessageKey, string>> = { fr, en };

/** Keys that exist as "name.one" and "name.other". */
export type PluralKey = MessageKey extends infer K
	? K extends `${infer Base}.one`
		? Base
		: never
	: never;

export function isMessageKey(key: string): key is MessageKey {
	return Object.hasOwn(fr, key) && Object.hasOwn(en, key);
}

export function message(lang: Lang, key: MessageKey): string {
	return MESSAGES[lang][key];
}

export function t(lang: Lang, key: MessageKey, params: Params = {}): string {
	return message(lang, key).replace(/\{(\w+)\}/g, (whole, name: string) =>
		params[name] === undefined ? whole : String(params[name]),
	);
}

const PLURALS: Record<Lang, Intl.PluralRules> = {
	fr: new Intl.PluralRules("fr"),
	en: new Intl.PluralRules("en"),
};

/** Picks the singular or plural text. `{count}` is always available. */
export function plural(lang: Lang, key: PluralKey, count: number): string {
	const form = PLURALS[lang].select(count) === "one" ? "one" : "other";
	return t(lang, `${key}.${form}` as MessageKey, { count });
}

/** "2 projets et 3 personnes", without what counts none. */
export function usersText(lang: Lang, projects: number, people: number): string {
	const parts = [projects && plural(lang, "count.projects", projects), people && plural(lang, "count.people", people)];
	return new Intl.ListFormat(lang).format(parts.filter((part) => typeof part === "string"));
}

/** Says "open source" only when the licence is one. `name` replaces a long licence name. */
export function licenseText(lang: Lang, license: string, name = license): string {
	return openSourceLicense(license) ? t(lang, "license.open", { name }) : license;
}

const LOCALES: Record<Lang, string> = { fr: "fr", en: "en-GB" };

/** "2026-12-27", the day it was where the reader is. */
export function localDay(iso: string | Date, timeZone = "UTC"): string {
	return new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone }).format(new Date(iso));
}

/** "December 27", with the year only when it is not the current one. */
export function formatDate(lang: Lang, iso: string, now = new Date(), timeZone = "UTC"): string {
	const text = new Intl.DateTimeFormat(LOCALES[lang], {
		day: "numeric", month: "long", timeZone,
		...(localDay(iso, timeZone).slice(0, 4) === localDay(now, timeZone).slice(0, 4) ? {} : { year: "numeric" }),
	}).format(new Date(iso));
	return lang === "fr" ? text.replace(/^1 /, "1er ") : text;
}

const calendarDay = (date: string | Date, timeZone: string) => Date.parse(localDay(date, timeZone)) / 86_400_000;

/** "hier", "il y a 3 semaines": counted in calendar days, in the largest unit that fits. */
export function formatAgo(lang: Lang, iso: string, now = new Date(), timeZone = "UTC"): string {
	const days = Math.max(0, calendarDay(now, timeZone) - calendarDay(iso, timeZone));
	const [count, unit] = days < 7 ? [days, "day" as const] : days < 30 ? [days / 7, "week" as const]
		: days < 365 ? [days / 30.4, "month" as const] : [days / 365, "year" as const];
	return new Intl.RelativeTimeFormat(LOCALES[lang], { numeric: unit === "day" ? "auto" : "always" }).format(-Math.max(count && 1, Math.floor(count)), unit);
}

/** "1 234" or "1,234". */
export function formatNumber(lang: Lang, value: number): string {
	return new Intl.NumberFormat(LOCALES[lang]).format(value);
}

/** A verb and what comes before the name: "a besoin de ", or "a besoin d’". */
export function verbBefore(lang: Lang, key: MessageKey, name: string): string {
	const verb = t(lang, key);
	const elides = lang === "fr" && verb.endsWith(" de") && /^[aeiouhàâäæéèêëîïôöœùûü]/i.test(name);
	return elides ? `${verb.slice(0, -1)}’` : `${verb} `;
}

/** The name of a language, written in the reader's language: "anglais". */
export function languageName(lang: Lang, code: WritingLang): string {
	return new Intl.DisplayNames([lang], { type: "language" }).of(code) ?? code;
}
