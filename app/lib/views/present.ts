import {
	isUsable, kindOf, reusable, type Item, type ResourceType, type ItemCard, type ItemFields, type Stats, type Lang, type Localized, type Provenance, type Use, type WritingLang,
} from "../domain/types";
import { type Outcome, type Stage, stageOf } from "../domain/stages";
import { openSourceLicense } from "../domain/licenses";
import { licenseText, type MessageKey, t, usersText } from "../i18n/messages";
import { itemPath } from "../i18n/paths";

/** A text as one reader sees it, with what is needed to say where it is from. */
export interface Passage<Fields> {
	fields: Fields;
	/** Language of the text shown, which is the original when none is ready. */
	lang: WritingLang;
	state: "original" | "translated" | "pending";
	from: WritingLang;
	provenance: Provenance | null;
	/** Only set for a translation, for "see the original". */
	original: Fields | null;
}

export function localize<Fields>(lang: Lang, text: Localized<Fields>): Passage<Fields> {
	const { lang: from, original, translations } = text;
	if (from === lang) {
		return { fields: original, lang: from, state: "original", from, provenance: null, original: null };
	}
	const translation = translations[lang];
	if (!translation) {
		return { fields: original, lang: from, state: "pending", from, provenance: null, original: null };
	}
	return {
		fields: translation.fields, lang, state: "translated", from, provenance: translation.provenance,
		original,
	};
}

/** Some fields are only filled in one language: the page then shows them as written. */
export function firstWritten(lang: Lang, text: Localized<ItemFields>, name: "already" | "todo" | "goal"): { text: string; lang?: WritingLang } {
	const shown = localize(lang, text);
	const versions: { fields: ItemFields; lang: WritingLang }[] = [
		{ fields: shown.fields, lang: shown.lang }, { fields: text.original, lang: text.lang },
		...Object.entries(text.translations).map(([code, { fields }]) => ({ fields, lang: code as WritingLang })),
	];
	const found = versions.find(({ fields }) => fields[name]);
	return { text: found?.fields[name] ?? "", lang: found && found.lang !== lang ? found.lang : undefined };
}

/** "Group build", or "Closed: solved". Null for a page that never was a request. */
export function stageText(lang: Lang, item: Pick<Item, "type" | "isMissing" | "stage" | "outcome">): string | null {
	const stage = stageOf(item);
	if (!stage) return null;
	if (item.outcome) return t(lang, "plain.fact", { name: t(lang, "stage.closed"), value: t(lang, `outcome.${item.outcome}`) });
	return t(lang, stage === "request" ? "facts.to_build" : stage === "build" ? "facts.build_open" : `stage.${stage}`);
}

/** What each field is called. A project uses two of them for its speciality and its open tasks. */
export function fieldKey({ type }: Pick<Item, "type">, field: keyof ItemFields): MessageKey {
	if (type === "project" && field === "already") return "field.strength";
	return type === "project" && field === "todo" ? "field.help" : `field.${field}`;
}

/** What a link to an item needs: its name, its tags, and its colour. */
export interface ItemRef {
	verified?: boolean;
	expertise?: string[];
	stats?: Stats;
	id: string;
	href: string;
	title: string;
	/** Set when the title is not in the reader's language. */
	titleLang: WritingLang | null;
	type: Item["type"];
	missing: boolean;
	/** Where it stands, for a page that is or was a request. */
	stage?: Stage;
	outcome?: Outcome;
}

export function itemRef(lang: Lang, item: Item & { stats?: Stats }): ItemRef {
	const passage = localize(lang, item.text);
	const stage = stageOf(item);
	return {
		...(stage && { stage }), ...(item.outcome && { outcome: item.outcome }),
		...(item.verified && { verified: true }), ...(item.expertise && {expertise:item.expertise.map(field=>field[lang])}), ...(item.stats && { stats: item.stats }), id: item.id, href: itemPath(item.slugs.en), title: passage.fields.title,
		titleLang: passage.lang === lang ? null : passage.lang, type: item.type, missing: item.isMissing,
	};
}

/** What a page is coloured by: whether it is closed, then its kind. */
export function toneOf({ type, missing, stage }: Pick<ItemRef, "type" | "missing" | "stage">): ReturnType<typeof kindOf> | "closed" {
	return stage === "closed" ? stage : kindOf({ type, isMissing: missing });
}

/** Requests and group builds count the projects that wait for them, and take one vote. */
export const isEffort = ({ type, missing }: Pick<ItemRef, "type" | "missing">) => missing || type === "build";

/** The class of a link to a page that does not simply exist. */
export function linkClass(ref: Pick<ItemRef, "type" | "missing" | "stage">): string | undefined {
	const tone = toneOf(ref);
	return tone === "missing" || tone === "build" || tone === "closed" ? tone : undefined;
}

export interface TopicRef {
	id: string;
	name: string;
	href: string;
}

const LABEL_COLOURS = 10;

/** One of the ten colours for each topic. It looks random, stays the same, and never repeats side by side. */
export function labelColours(ids: string[]): number[] {
	const taken: number[] = [];
	for (const id of ids) {
		let colour = [...id].reduce((sum, letter) => (sum * 31 + (letter.codePointAt(0) ?? 0)) % 9973, 7) % LABEL_COLOURS;
		while (taken.length < LABEL_COLOURS && taken.includes(colour)) colour = (colour + 1) % LABEL_COLOURS;
		taken.push(colour);
	}
	return taken;
}

/** What helps to choose a project or a resource. */
export interface Evidence {
	/** What others can reuse: code, data, an API or a model. */
	reuse: ResourceType[];
	projects: number;
	people: number;
	license: string | null;
}

/** "data · used by 2 projects · open source (MIT)": what can be reused, who uses it, then the licence. */
export function evidenceText(lang: Lang, evidence: Evidence | null): string {
	if (!evidence) return "";
	const { reuse, projects, people, license } = evidence;
	return [
		reuse.map((type) => t(lang, `tag.${type}`)).join(", "),
		projects + people > 0 ? t(lang, "list.used", { who: usersText(lang, projects, people) }) : "",
		license ? licenseText(lang, license, openSourceLicense(license) ?? license) : "",
	].filter(Boolean).join(" · ");
}

/** How many organisations are named under the title. The reviews name them all. */
const NAMED = 3;

/** "Used by 3 people, including example.org", under the title of a page. */
export function proofText(lang: Lang, projects: number, uses: Use[]): string | null {
	if (projects + uses.length === 0) return null;
	const who = usersText(lang, projects, uses.length);
	const domains = [...new Set(uses.flatMap((use) => use.domain ?? []))].slice(0, NAMED);
	if (domains.length === 0) return t(lang, "item.used", { who });
	return t(lang, uses.length === 1 ? "item.used_at" : "item.used_with", { who, domains: new Intl.ListFormat(lang).format(domains) });
}

/** One entry of a list. */
export interface ListEntry {
	ref: ItemRef;
	summary: string;
	summaryLang: WritingLang | null;
	pending: boolean;
	/** How many projects need it. Null for what already exists. */
	needed: number | null;
	solutionCount: number | null;
	/** How far a group build has gone. */
	progress: Tally | null;
	/** Who uses it and under which licence. Null for a request, a standard and a profile. */
	evidence: Evidence | null;
}

/** How many sections a group build has, how many are solved, and how many closed without a solution. */
export interface Tally { done: number; closed: number; total: number }

export function listEntry(lang: Lang, item: ItemCard): ListEntry {
	const passage = localize(lang, item.text);
	return {
		ref: itemRef(lang, item), summary: passage.fields.summary,
		summaryLang: passage.lang === lang ? null : passage.lang, pending: passage.state === "pending",
		solutionCount: item.isMissing || item.type === "build" ? item.solutions?.length ?? 0 : null,
		needed: item.isMissing ? item.neededBy : (item.type === "build" && item.neededBy) || null,
		progress: item.sections ? { done: item.sectionsDone ?? 0, closed: item.sectionsClosed ?? 0, total: item.sections } : null,
		evidence: isUsable(item) ? { reuse: reusable(item), projects: item.usedBy, people: item.users, license: item.license ?? item.github?.license ?? null } : null,
	};
}
