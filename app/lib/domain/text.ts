/** Lowercase, without accents, ligatures or typographic quotes. */
export function fold(text: string): string {
	return text
		.normalize("NFD")
		.replace(/\p{M}+/gu, "")
		.toLowerCase()
		.replaceAll("œ", "oe")
		.replaceAll("æ", "ae")
		.replaceAll("ß", "ss")
		.replaceAll("ø", "o")
		.replaceAll("ł", "l")
		.replace(/[’‘`´]/g, "'");
}

const STOP_WORDS = new Set(
	(
		"a au aux avec ce ces cet cette d dans de des du elle en entre est et il ils j je l la le les leur " +
		"leurs lui m ma mais me mes mon n ne nos notre nous on ou par pas pour qu que qui s sa se ses son " +
		"sont sur t te tes toi ton tu un une vos votre vous y " +
		"an and are as at be by for from in into is it its my of on or our that the their them they this " +
		"to we which with you your"
	).split(" "),
);

const COMMON = {
	fr: new Set((
		"le la les un une des du de et est pour dans avec qui que sur vos votre ton tes aux par ou plus sans ce ces " +
		"son ses je j tu il elle nous vous ils elles ca c en mon ma mes ta sa au bonjour salut merci oui non peut peux " +
		"veux fait faire suis cherche recherche projet outil carte cartes donnees viens demain soir aujourd hui bonsoir " +
		"ici aussi bien tres comment quand pourquoi cette cet comme libre pas comment va partager voir lire creer " +
		"pouvez avons sont toi tout chaque encore disponible faut liens trouver ensemble se voit parle bientot contacter"
	).split(" ")),
	en: new Set((
		"the an of and is for in with that to your from by or more without this these its are be i you he she we " +
		"they my it our their her his about hello hi hey thanks thank yes no do does need want looking can will has " +
		"have am was were please project tool data map maps tomorrow today here how where when what why free open read " +
		"build works use find share there not see make create people together available now all new already nice work good great soon"
	).split(" ")),
};

/**
 * French or English, from the small words of a text, or null when it cannot tell.
 * Ignore URLs and code. An explicit choice always takes priority.
 */
export function guessLang(text: string): "fr" | "en" | null {
	const prose = text.replace(/@[\p{L}\p{N}-]+|https?:\/\/\S+|`[^`]*`|\[\[.*?\]\]/gu, " ");
	// "on", "a", "me" and "AI" are ambiguous in isolation.
	const found = fold(prose).match(/[a-z]+/g) ?? [];
	const count = (lang: keyof typeof COMMON) => found.filter((word) => COMMON[lang].has(word)).length;
	const [french, english] = [count("fr") + (/[éèêàçùœîôâûëï]/i.test(prose) ? 1 : 0), count("en")];
	return french === english ? null : french > english ? "fr" : "en";
}

/** Just enough stemming for French and English plurals and verb endings. */
function stem(word: string): string {
	if (word.length <= 3) return word;
	return word.replace(/(?:aux|eaux)$/, "al").replace(/(?:ees|es|ee|s|x|e)$/, "");
}

/** Meaningful words of a text, folded and stemmed, without duplicates. */
export function words(text: string): string[] {
	const found = fold(text).match(/[\p{L}\p{N}]+/gu) ?? [];
	return [...new Set(found.filter((word) => !STOP_WORDS.has(word)).map(stem))];
}

/** Whether two names say the same thing: "Map" and "maps". */
export function sameWords(a: string, b: string): boolean {
	const [left, right] = [words(a).join(" "), words(b).join(" ")];
	return left !== "" && left === right;
}

/**
 * Turns a title into the last part of an address: "Lecteur d’arbres" gives
 * "lecteur-d-arbres". Scripts without Latin letters keep their own letters.
 */
export function slugify(title: string): string {
	const slug = fold(title)
		.replace(/[^\p{L}\p{N}]+/gu, "-")
		.replace(/^-+|-+$/g, "");
	return slug.slice(0, 80).replace(/-+$/, "");
}

const LEADING_ARTICLE: Record<string, RegExp> = {
	fr: /^(?:de la |de l[’']|du |des |une |un |les |le |la |l[’'])/i,
	en: /^(?:some |an |a |the )/i,
};

export function capitalize(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The whole sentences of a text that is too long, when they hold at least half of
 * what fits. A short word before the point may be an abbreviation: "St.", "e.g.".
 */
export function wholeSentences(text: string, max: number): string | null {
	const sentences = /^.*\p{L}{4}[.!?](?=\s)/su.exec(text.slice(0, max))?.[0] ?? "";
	return sentences.length >= max / 2 ? sentences : null;
}

/** Cuts between two words, and says so with "…". */
export function shorten(text: string, max: number): string {
	if (text.length <= max) return text;
	const cut = text.slice(0, max - 1);
	const space = cut.lastIndexOf(" ");
	return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:]+$/, "")}…`;
}

/** A line written after "which is used to" becomes a sentence of its own. */
export function toSentence(text: string, max: number): string {
	// Punctuation added after Markdown can break a fence or change an address.
	if (/[\n*_`~[\]<>]|\+\+|https:\/\//.test(text)) return text;
	const line = capitalize(text);
	return !line || line.length >= max || /[\p{P}\p{Lo}]$/u.test(line) ? line : `${line}.`;
}

/** "a tree reader", typed inside a sentence, becomes "Tree reader". */
export function nameFromPhrase(phrase: string, lang: string): string {
	const article = LEADING_ARTICLE[lang];
	const name = article ? phrase.replace(article, "") : phrase;
	return capitalize(name || phrase);
}
