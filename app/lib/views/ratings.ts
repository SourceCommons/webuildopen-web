import { picturePath } from "../domain/drawings";
import { PRO_PRICES, type PromptCard, type Rating } from "../domain/ratings";
import { tagRefs } from "../domain/tags";
import type { Lang } from "../domain/types";
import { t } from "../i18n/messages";
import { itemPath, promptPath } from "../i18n/paths";
import type { Repository } from "../repository/types";

export type Author = Awaited<ReturnType<typeof authorsOf>> extends (id: string) => infer One ? One : never;

/** Who wrote something: their name, their picture, their page and what they are an expert in. */
export async function authorsOf(repository: Repository, lang: Lang, ids: string[]) {
	const profiles = await repository.profiles([...new Set(ids)]);
	const pages = await repository.getItems([...profiles.values()].flatMap(({ itemId }) => itemId ?? []));
	return (id: string) => {
		const profile = profiles.get(id);
		const page = profile?.itemId ? pages.get(profile.itemId) : undefined;
		return {
			name: profile?.name ?? t(lang, "author.gone"), picture: profile ? picturePath(profile) : null,
			href: page ? itemPath(page.slugs.en) : null, verified: !!page?.verified, expert: !!page?.expertise,
			fields: page?.expertise?.map((field) => field[lang]) ?? [],
		};
	};
}

/** Each review in the language of the reader, with its original when it was translated. */
export async function ratingViews(repository: Repository, lang: Lang, ratings: Rating[], moderates = false) {
	const authorOf = await authorsOf(repository, lang, ratings.map(({ by }) => by));
	return ratings.map(({ id, by, stars, body, lang: from, translated, expert, shown, at, edited, mine }) => {
		const ready = from !== lang && translated?.to === lang ? translated.body : null;
		return { id, stars, text: ready ?? body, original: ready && body, from, expert, shown, at, edited, mine, canDelete: mine || (moderates && !expert), author: authorOf(by) };
	});
}
export type RatingView = Awaited<ReturnType<typeof ratingViews>>[number];

/** The title in the language of the reader. The prompt itself stays as it was written. */
export function promptTitle(lang: Lang, { lang: from, title, translated }: Pick<PromptCard, "lang" | "title" | "translated">) {
	const ready = from !== lang && translated?.to === lang ? translated.title : null;
	return { title: ready ?? title, original: ready && title, titleLang: ready || from === lang ? null : from, from };
}

export async function promptEntries(repository: Repository, lang: Lang, prompts: PromptCard[]) {
	const authorOf = await authorsOf(repository, lang, prompts.map(({ by }) => by));
	return prompts.map((prompt) => ({
		...promptTitle(lang, prompt), id: prompt.id, href: promptPath(prompt.id), excerpt: prompt.excerpt, private: prompt.audience === "experts",
		count: prompt.count, average: prompt.average, topics: tagRefs(lang, prompt.tags), author: authorOf(prompt.by),
	}));
}
export type PromptEntry = Awaited<ReturnType<typeof promptEntries>>[number];

const SYMBOLS: Record<Lang, Record<keyof typeof PRO_PRICES, string>> = {
	fr: { CAD: "{price}\u00a0$\u00a0CA", USD: "{price}\u00a0$\u00a0US", EUR: "{price}\u00a0€" },
	en: { CAD: "CA${price}", USD: "US${price}", EUR: "€{price}" },
};
/** "4,99 $ CA", "3,99 $ US" and "3,99 €", as each language writes them. */
export const proPrices = (lang: Lang) => (Object.keys(PRO_PRICES) as (keyof typeof PRO_PRICES)[]).map((currency) =>
	SYMBOLS[lang][currency].replace("{price}", new Intl.NumberFormat(lang, { minimumFractionDigits: 2 }).format(PRO_PRICES[currency])));

/** "1,2 Mo" or "1.2 MB". */
export function fileSize(lang: Lang, bytes: number): string {
	const [unit, size] = bytes < 1e6 ? ["kilobyte", Math.max(1, Math.round(bytes / 1024))] : ["megabyte", bytes / 1024 / 1024];
	return new Intl.NumberFormat(lang, { style: "unit", unit: String(unit), maximumFractionDigits: 1 }).format(Number(size));
}
