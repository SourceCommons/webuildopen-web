import {
	isPeople, isResource, isUsable, type Item, type ItemCard, type ItemFields, type Stats, type Lang, type Localized, type Provenance, type Space, type Use, type WritingLang,
} from "../domain/types";
import { byVisits } from "../domain/search";
import { openSourceLicense } from "../domain/licenses";
import { licenseText, type MessageKey, t, usersText } from "../i18n/messages";
import { communityPath, itemPath } from "../i18n/paths";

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

/** What each field is called. A project uses two of them for its speciality and its open tasks. */
export function fieldKey({ type }: Pick<Item, "type">, field: keyof ItemFields): MessageKey {
	if (type === "project" && field === "already") return "field.strength";
	return type === "project" && field === "todo" ? "field.help" : `field.${field}`;
}

/** What a link to an item needs: its name, its tags, and its colour. */
export interface ItemRef {
	verified?: boolean;
	stats?: Stats;
	id: string;
	href: string;
	title: string;
	/** Set when the title is not in the reader's language. */
	titleLang: WritingLang | null;
	type: Item["type"];
	missing: boolean;
}

export function itemRef(lang: Lang, item: Item & { stats?: Stats }): ItemRef {
	const passage = localize(lang, item.text);
	return {
		...(item.verified && { verified: true }), ...(item.stats && { stats: item.stats }), id: item.id, href: itemPath(lang, item.slugs[lang]), title: passage.fields.title,
		titleLang: passage.lang === lang ? null : passage.lang, type: item.type, missing: item.isMissing,
	};
}

/** A community, by the name it has for this reader. */
export interface CommunityRef {
	id: string;
	name: string;
	href: string;
	uses: number;
}

export function communityRef(lang: Lang, { id, names, slugs, uses }: Space): CommunityRef {
	return { id, name: names[lang], href: communityPath(slugs[lang]), uses };
}

/** What a community holds, by kind, and the pages people open most. */
export interface CommunityEntry extends CommunityRef {
	sentence: string | null;
	counts: { members: number; projects: number; requests: number; resources: number };
	top: ItemRef[];
}

const TOP = 4;

export function communityEntry(lang: Lang, space: Space, items: ItemCard[]): CommunityEntry {
	const own = items.filter((item) => item.spaces.includes(space.id));
	const count = (belongs: (item: ItemCard) => boolean) => own.filter(belongs).length;
	return {
		...communityRef(lang, space), sentence: space.summaries?.[lang] ?? null,
		counts: {
			members: space.members,
			projects: count((item) => item.type === "project"), requests: count((item) => item.isMissing),
			resources: count((item) => !item.isMissing && isResource(item.type)),
		},
		top: byVisits(own.filter((item) => !isPeople(item.type))).slice(0, TOP).map((item) => itemRef(lang, item)),
	};
}

/** What helps to choose a project or a resource. */
export interface Evidence {
	projects: number;
	people: number;
	license: string | null;
}

/** "used by 2 projects · open source (MIT)": who uses it first, then the licence. */
export function evidenceText(lang: Lang, evidence: Evidence | null): string {
	if (!evidence) return "";
	const { projects, people, license } = evidence;
	return [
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
	/** Who uses it and under which licence. Null for a request, a standard and a profile. */
	evidence: Evidence | null;
}

export function listEntry(lang: Lang, item: ItemCard): ListEntry {
	const passage = localize(lang, item.text);
	return {
		ref: itemRef(lang, item), summary: passage.fields.summary,
		summaryLang: passage.lang === lang ? null : passage.lang, pending: passage.state === "pending",
		needed: item.isMissing ? item.neededBy : null,
		evidence: isUsable(item) ? { projects: item.usedBy, people: item.users, license: item.license ?? item.github?.license ?? null } : null,
	};
}
