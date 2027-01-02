import type { Move, Outcome } from "./stages";

/** Languages the interface is written in. People may write in any language. */
export const LANGS = ["fr", "en"] as const;
export type Lang = (typeof LANGS)[number];

/** Languages offered to people when they write something. */
export const WRITING_LANGS = [
	"fr", "en", "ar", "de", "es", "it", "ja", "nl", "pl", "pt", "ro", "tr", "uk", "vi", "zh",
] as const;
export type WritingLang = (typeof WRITING_LANGS)[number];

export const RESOURCE_TYPES = ["code", "data", "api", "model"] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const ITEM_TYPES = [
	"project", ...RESOURCE_TYPES, "standard", "build", "person", "organization",
] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const VERBS = [
	"uses", "follows", "needs", "solves", "maintained_by", "derived_from", "part_of",
] as const;
export type Verb = (typeof VERBS)[number];

export const LINK_ORIGINS = ["declared", "detected", "confirmed"] as const;
export type LinkOrigin = (typeof LINK_ORIGINS)[number];

export const PROVENANCES = ["automatic", "reviewed"] as const;
export type Provenance = (typeof PROVENANCES)[number];

/** Something a person wrote, in its original language, plus stored translations. */
export interface Localized<Fields> {
	lang: WritingLang;
	original: Fields;
	translations: Partial<Record<Lang, { fields: Fields; provenance: Provenance }>>;
}

export interface ItemFields {
	title: string;
	/** One line, shown in lists. */
	summary: string;
	/** Overview, optionally formatted in Markdown. */
	body: string;
	/** Speciality or existing work, as Markdown or a plain list. */
	already: string;
	/** Where to contribute, as Markdown or a plain list. */
	todo: string;
	/** How a request or a group build knows it is done. */
	goal?: string;
}

export type Expertise = Record<Lang,string>;

export interface Item {
	/** Rights are independent of the public team list. */
	managed?: boolean;
	canManage?: boolean;
	verified?: boolean;
	/** Present for a verified expert, even before the first field is named. */
	expertise?: Expertise[];
	openCall?: boolean;
	id: string;
	type: ItemType;
	isMissing: boolean;
	/** What a project lets others reuse, besides being a project. */
	offers?: ResourceType[];
	/** Set once a request went live. Closing keeps it, for a later return. */
	stage?: "live";
	/** Set when the page is closed. */
	outcome?: Outcome;
	/** Where the work goes on, when it moved. Always https. */
	movedUrl?: string;
	/** Repository, dataset or official page. Always https. */
	url: string | null;
	/** Null means unknown, never "open". */
	license: string | null;
	spaces: string[];
	/** Catalogue topics and keywords, shared by all translations. */
	tags?: string[];
	createdBy: string;
	createdAt: string;
	text: Localized<ItemFields>;
	slugs: Record<Lang, string>;
}

/** An item with the numbers shown next to it, always computed from links. */
export const REACTIONS = ["like", "thanks", "love", "wow"] as const;
export type Reaction = typeof REACTIONS[number];
export type Stats = Record<Reaction, number> & { visits: number; mine: Reaction | null };
export const EMPTY_STATS: Stats = { visits: 0, like: 0, thanks: 0, love: 0, wow: 0, mine: null };

export interface ItemCard extends Item {
	stats?: Stats;
	/** The projects and resources offered as an answer to a request. */
	solutions?: string[];
	/** The open group build that a request belongs to. */
	buildId?: string;
	/** On a group build and its sections: this person is on its team, contributors included. */
	canArrange?: boolean;
	/** How many requests a group build gathers, how many are solved, and how many closed another way. */
	sections?: number;
	sectionsDone?: number;
	sectionsClosed?: number;
	/** What GitHub says of the repository, read once a day. */
	github?: {
		stars: number; pushedAt: string; owner?: string | null; organization: boolean;
		homepage: string | null; language: string | null; license: string | null;
	};
	neededBy: number;
	usedBy: number;
	/** How many people say they use it, whoever looks after it aside. */
	users: number;
}

export interface Link {
	id: string;
	from: string;
	verb: Verb;
	to: string;
	origin: LinkOrigin;
	by: string;
	at: string;
}

export interface MessageVotes {
	total: number;
	mine: boolean;
}

export interface Message {
	parentId?: string;
	taskId?: string;
	id: string;
	edited?: boolean;
	itemId: string;
	by: string;
	at: string;
	text: Localized<{ text: string }>;
}

/** A word shared by several pages, with a page of its own. */
export interface Space {
	canDelete?: boolean;
	/** The person who started it, the members they named and the superadmins. */
	canManage?: boolean;
	/** The person who started it and the superadmins choose who helps. */
	canName?: boolean;
	/** The version of the drawing behind its name, when there is one. */
	backdrop?: string | null;
	/** How many requests and group builds it holds, or held. */
	efforts: number;
	id: string;
	slugs: Record<Lang, string>;
	names: Record<Lang, string>;
	/** Its translated names. They help to find it, and are not shown. */
	aliases?: string[];
	/** What it is about, in one sentence. New communities have none yet. */
	summaries?: Partial<Record<Lang, string>>;
	/** How many pages carry it. */
	uses: number;
	/** How many people joined it. */
	members: number;
}

/** Someone who says they use a project or a resource. */
export interface Use {
	by: string;
	at: string;
	/** Their review, written like any other message. */
	messageId: string | null;
	/** The domain of their confirmed email, when they agreed to show it. */
	domain: string | null;
}

export interface Profile {
	superadmin?: boolean;
	id: string;
	name: string;
	/** The public page of this person or organization, when there is one. */
	itemId: string | null;
	/** Whether there is a photo to show, from a public account. */
	hasPhoto: boolean;
	/** Set for a photo they sent themselves. Another file, another version. */
	photoVersion: string | null;
	/** The drawing this person picked. Null means their photo, or else their own drawing. */
	drawing: number | null;
	/** The drawing given with the account. */
	ownDrawing: number;
}

export const REVISION_KINDS = [
	"created", "text_edited", "type_edited", "image_edited", "address_edited", "linked", "use_confirmed", "built", "message_added",
	"use_declared", "review_added", "stage_changed",
] as const;
export type RevisionKind = (typeof REVISION_KINDS)[number];

export interface Revision {
	/** Personal context is present only in the recipient's News. */
	reason?: "reply" | "mention";
	messageId?: string;
	id: string;
	itemId: string;
	by: string;
	at: string;
	kind: RevisionKind;
	/** Set for text edits. */
	lang?: WritingLang;
	before?: Partial<ItemFields>;
	after?: Partial<ItemFields>;
	/** Set for links. */
	verb?: Verb;
	otherId?: string;
	origin?: LinkOrigin;
	/** Set when a missing piece was built, an address changed or the work moved. */
	url?: string | null;
	/** Set for a change of stage. */
	move?: Move;
	outcome?: Outcome;
}

export function isResource(type: ItemType): type is ResourceType {
	return (RESOURCE_TYPES as readonly string[]).includes(type);
}

/** What others can reuse of a project: some are only that, others offer a part of themselves. */
export function reusable({ type, isMissing, offers = [] }: Pick<Item, "type" | "isMissing" | "offers">): ResourceType[] {
	if (isMissing) return [];
	return RESOURCE_TYPES.filter((one) => one === type || offers.includes(one));
}

/** The kind of page that people see. Code or data on its own is a project like the others. */
export function kindOf({ type, isMissing }: Pick<Item, "type" | "isMissing">): "missing" | Exclude<ItemType, ResourceType> {
	if (isMissing) return "missing";
	return isResource(type) ? "project" : type;
}

/** People can only say they use what already exists. */
export function isUsable(item: Pick<Item, "type" | "isMissing">): boolean {
	return acceptsImage(item);
}

export function acceptsImage(item: Pick<Item, "type" | "isMissing">): boolean {
	return !item.isMissing && (item.type === "project" || isResource(item.type));
}

export function isPeople(type: ItemType): boolean {
	return type === "person" || type === "organization";
}

export function isLang(value: unknown): value is Lang {
	return value === "fr" || value === "en";
}

export function otherLang(lang: Lang): Lang {
	return lang === "fr" ? "en" : "fr";
}
