import { shownTags } from "../domain/tags";
import { githubLicense, publicHomepage } from "../importer/github";
import { z } from "zod";
import { expertise } from "../domain/experts";
import { slugify, wholeSentences } from "../domain/text";
import { LIMITS } from "../domain/limits";
import { MOVES, OUTCOMES } from "../domain/stages";
import {
	REACTIONS, type Item, type ItemCard, type ItemFields, ITEM_TYPES, type Lang, LANGS, type Link, LINK_ORIGINS, RESOURCE_TYPES,
	type Localized, type Message, type Profile, type Revision, REVISION_KINDS, type Space, type Use, VERBS, WRITING_LANGS, type WritingLang,
} from "../domain/types";

/** What the database answers, checked before the pages use it. */

const date = z.string().transform((value) => new Date(value).toISOString());
/** Empty when the account was deleted: the change stays, without a name. */
const author = z.string().nullable().transform((id) => id ?? "");
const lang = z.enum(WRITING_LANGS);
const provenance = z.enum(["original", "automatic", "reviewed", "pending"]);

interface TextRow<Fields> {
	lang: WritingLang;
	provenance: z.infer<typeof provenance>;
	fields: Fields;
}

function localized<Fields>(rows: TextRow<Fields>[]): Localized<Fields> {
	const original = rows.find((row) => row.provenance === "original");
	if (!original) throw new Error("A text has no original.");
	const translations: Localized<Fields>["translations"] = {};
	for (const site of LANGS) {
		const row = rows.find((one) => one.lang === site);
		if (row?.provenance === "automatic" || row?.provenance === "reviewed") {
			translations[site] = { fields: row.fields, provenance: row.provenance };
		}
	}
	return { lang: original.lang, original: original.fields, translations };
}

export const directRows = z.array(z.object({
	id: z.string(), sender: z.string(), recipient: z.string(), created_at: date,
	edited_at: date.nullable(), lang, body: z.string(), translations: z.record(z.string(), z.string()),
}).transform((row) => ({
	id: row.id, by: row.sender, recipient: row.recipient, at: row.created_at, edited: Boolean(row.edited_at),
	text: localized([
		{ lang: row.lang, provenance: "original", fields: { text: row.body } },
		...LANGS.flatMap((site) => row.translations[site]
			? [{ lang: site, provenance: "automatic" as const, fields: { text: row.translations[site] } }] : []),
	]),
})));

// Older automatic translations were cut at 160 characters.
function mend(summary: string) {
	const limit = summary.length <= 160 ? 160 : LIMITS.summary;
	return (summary.length > limit - 25 && summary.endsWith("…") && wholeSentences(summary, limit)) || summary;
}

const itemText = z.object({
	lang, provenance, slug: z.string().nullable(), title: z.string(), summary: z.string(),
	body: z.string(), already: z.string(), todo: z.string(), goal: z.string(),
}).transform(({ lang: written, provenance: from, slug, goal, ...fields }) => ({
	lang: written, provenance: from, slug,
	// Older translations were cut between two words when they were too long.
	fields: { ...fields, summary: from === "automatic" ? mend(fields.summary) : fields.summary, ...(goal && { goal }) } satisfies ItemFields,
}));

export const CARD_COLUMNS =
	"id, type, is_missing, url, license, created_by, created_at, texts, communities, needed_by, used_by, visits, likes, thanks, loves, wows, my_reaction, managed, can_manage, verified, expertise, open_call, stars, pushed_at, github_info, users, stage, outcome, moved_url, tags, solutions, offers, build_id, can_arrange, sections, sections_done, sections_closed";

export const cardRows = z.array(
	z.object({
		id: z.string(), type: z.enum(ITEM_TYPES), is_missing: z.boolean(), url: z.string().nullable(),
		license: z.string().nullable(), created_by: author, created_at: date, texts: z.array(itemText),
		solutions: z.array(z.string()).optional(),
		offers: z.array(z.enum(RESOURCE_TYPES)), build_id: z.string().nullable(), can_arrange: z.boolean().nullable(),
		sections: z.number(), sections_done: z.number(), sections_closed: z.number().optional(),
		tags: z.array(z.string()).optional(), communities: z.array(z.string()), needed_by: z.number(), used_by: z.number(), users: z.number(),
		managed: z.boolean(), can_manage: z.boolean(), verified: z.boolean(),
		expertise:z.array(expertise).nullish(), open_call:z.boolean().optional(),
		stage: z.literal("live").nullable(), outcome: z.enum(OUTCOMES).nullable(), moved_url: z.string().nullable(),
		visits: z.number(), likes: z.number(), thanks: z.number(), loves: z.number(), wows: z.number(), my_reaction: z.enum(REACTIONS).nullable(),
		stars: z.number().nullable(), pushed_at: date.nullable(),
		github_info: z.object({
			owner: z.string().nullish(), organization: z.boolean().nullish(), homepage: z.string().nullish(), language: z.string().nullish(),
			license: z.object({ spdx_id: z.string().nullish(), name: z.string().nullish() }).nullish(),
		}).nullish(),
	}).transform((row): ItemCard => {
		const slug = (site: Lang) => row.texts.find((text) => text.lang === site)?.slug ?? "";
		const item: Item = {
			id: row.id, type: row.type, isMissing: row.is_missing, url: row.url, license: row.license,
			...(row.stage && { stage: row.stage }), ...(row.offers.length > 0 && { offers: row.offers }), ...(row.outcome && { outcome: row.outcome }), ...(row.moved_url && { movedUrl: row.moved_url }),
			tags: shownTags(row.tags), spaces: row.communities, createdBy: row.created_by, createdAt: row.created_at,
			text: localized(row.texts), slugs: { fr: slug("fr"), en: slug("en") },
		};
		return { ...item, ...(row.expertise && {expertise:row.expertise}), ...(row.open_call && {openCall:true}), solutions: row.solutions, ...(row.build_id && { buildId: row.build_id }), canArrange: !!row.can_arrange,
			...(row.type === "build" && { sections: row.sections, sectionsDone: row.sections_done, sectionsClosed: row.sections_closed ?? 0 }), managed: row.managed, canManage: row.can_manage, verified: row.verified, neededBy: row.needed_by, usedBy: row.used_by, users: row.users,
			stats: { visits: row.visits, like: row.likes, thanks: row.thanks, love: row.loves, wow: row.wows, mine: row.my_reaction },
			...(row.stars !== null && row.pushed_at && { github: {
				stars: row.stars, pushedAt: row.pushed_at, owner: row.github_info?.owner, organization: !!row.github_info?.organization,
				homepage: publicHomepage(row.github_info?.homepage), language: row.github_info?.language ?? null,
				license: githubLicense(row.github_info?.license),
			} }),
		};
	}),
);

export const LINK_COLUMNS = "id, from_item, verb, to_item, origin, author, created_at";

export const linkRows = z.array(
	z.object({
		id: z.string(), from_item: z.string(), verb: z.enum(VERBS), to_item: z.string(),
		origin: z.enum(LINK_ORIGINS), author, created_at: date,
	}).transform((row): Link => ({
		id: row.id, from: row.from_item, verb: row.verb, to: row.to_item, origin: row.origin,
		by: row.author, at: row.created_at,
	})),
);

export const MESSAGE_COLUMNS = "id, item_id, parent_id, task_id, author, created_at, message_texts (lang, provenance, body, edited_at)";

export const messageVote = z.object({ total: z.number().int().nonnegative(), mine: z.boolean() });
export const messageVoteRows = z.array(messageVote.extend({ message_id: z.string() }));

export const messageRows = z.array(
	z.object({
		id: z.string(), item_id: z.string(), parent_id: z.string().nullable(), task_id: z.string().nullish(), author, created_at: date,
		message_texts: z.array(
			z.object({ lang, provenance, body: z.string(), edited_at: date.nullable() }).transform((text) => ({
				edited: Boolean(text.edited_at),
				lang: text.lang, provenance: text.provenance, fields: { text: text.body },
			})),
		),
	}).transform((row): Message => ({
		id: row.id, itemId: row.item_id, taskId: row.task_id ?? undefined, parentId: row.parent_id ?? undefined, by: row.author, at: row.created_at, text: localized(row.message_texts),
		edited: row.message_texts.some((text) => text.edited),
	})),
);

export const REVISION_COLUMNS =
	"id, item_id, author, created_at, kind, lang, before, after, verb, other_item, origin, url";

const fields = z.object({
	title: z.string(), summary: z.string(), body: z.string(), already: z.string(), todo: z.string(), goal: z.string(),
}).partial();

export const changeRows = z.array(z.object({ item_id: z.string(), created_at: date }));

export const revisionRows = z.array(
	z.object({
		reason: z.enum(["reply", "mention"]).nullish(), message_id: z.string().nullish(),
		id: z.number(), item_id: z.string(), author, created_at: date, kind: z.enum(REVISION_KINDS),
		lang: lang.nullable(), before: fields.nullable(), verb: z.enum(VERBS).nullable(),
		after: fields.extend({ stage: z.enum(MOVES).optional(), outcome: z.enum(OUTCOMES).optional() }).nullable(),
		other_item: z.string().nullable(), origin: z.enum(LINK_ORIGINS).nullable(), url: z.string().nullable(),
	}).transform(({ after: change, ...row }): Revision => {
		const { stage: move, outcome, ...after } = change ?? {};
		return {
			...(row.reason && { reason: row.reason }),
			...(row.message_id && { messageId: row.message_id }),
			id: String(row.id), itemId: row.item_id, by: row.author, at: row.created_at, kind: row.kind,
			...(row.lang && { lang: row.lang }),
			...(row.before && { before: row.before }),
			...(Object.keys(after).length > 0 && { after }),
			...(move && { move }),
			...(outcome && { outcome }),
			...(row.verb && { verb: row.verb }),
			...(row.other_item && { otherId: row.other_item }),
			...(row.origin && { origin: row.origin }),
			url: row.url,
		};
	}),
);

export const spaceRows = z.array(
	z.object({
		id: z.string(), uses: z.number(), members: z.number(), efforts: z.number(), backdrop: z.string().nullable(),
		can_delete: z.boolean().optional(), can_manage: z.boolean().optional(), can_name: z.boolean().optional(),
		texts: z.array(z.object({ lang: z.enum(LANGS), slug: z.string(), name: z.string(), summary: z.string().nullable() })),
	}).transform(({ id, uses, members, efforts, backdrop, texts, can_delete, can_manage, can_name }): Space => {
		const text = (site: Lang) => texts.find((one) => one.lang === site);
		// A community is known by the name its first page gave it, in every language, like its
		// address. "citybuilders" stays "citybuilders", even next to a French text.
		const own = texts.find(({ name }) => slugify(name) === id)?.name ?? id;
		return {
			id, uses, members, efforts, backdrop, canDelete: can_delete, canManage: can_manage, canName: can_name,
			slugs: { fr: text("fr")?.slug ?? id, en: text("en")?.slug ?? id },
			names: { fr: own, en: own }, aliases: texts.map(({ name }) => name),
			summaries: { fr: text("fr")?.summary ?? undefined, en: text("en")?.summary ?? undefined },
		};
	}),
);

export const useRows = z.array(
	z.object({ profile_id: z.string(), message_id: z.string().nullable(), domain: z.string().nullable(), created_at: date })
		.transform((row): Use => ({ by: row.profile_id, at: row.created_at, messageId: row.message_id, domain: row.domain })),
);

export const PROFILE_COLUMNS = "id, display_name, item_id, has_photo, photo_version, drawing, own_drawing";

export const profileRows = z.array(
	z.object({
		id: z.string(), display_name: z.string(), item_id: z.string().nullable(), has_photo: z.boolean(),
		photo_version: z.string().nullable(), drawing: z.number().nullable(), own_drawing: z.number(),
	}).transform((row): Profile => ({
		id: row.id, name: row.display_name, itemId: row.item_id, hasPhoto: row.has_photo,
		photoVersion: row.photo_version, drawing: row.drawing, ownDrawing: row.own_drawing,
	})),
);

export const foundRows = z.array(z.object({ item_id: z.string() })).transform((rows) =>
	rows.map((row) => row.item_id),
);
