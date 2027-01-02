import { markdownText } from "~/lib/views/markdown";
import { data, redirect } from "react-router";
import { mayDelete, mayEdit } from "../domain/edits";
import type { TabsData } from "~/components/item-tabs";
import { repositoryPath } from "../domain/mentions";
import { fold } from "../domain/text";
import { allFields } from "../domain/search";
import { WORKS_TO_BUILD, stageOf } from "../domain/stages";
import { isPeople, isResource, isUsable, type Item, type ItemCard, type Lang, type Link, type Profile } from "../domain/types";
import { type MessageKey, t } from "../i18n/messages";
import { type Alternates, bothLangs, itemPath, itemSlug, itemTextPath, type PageKey, pagePath } from "../i18n/paths";
import type { Repository } from "../repository/types";
import type { Crumb } from "./page";
import { itemRef, localize } from "./present";
import { lookupIn, type NameLookup, namesIn } from "./rich-text";

type ItemTab = "history" | "edit" | "manage";

/**
 * Finds the item of an address, follows a former address, or answers 404.
 * With 307, a form sent to a former address is sent again, with everything typed.
 */
export async function requireItem(
	repository: Repository, lang: Lang, slug: string, tab?: ItemTab | "text", moved: 301 | 307 = 301,
): Promise<ItemCard> {
	const found = await repository.findItem(lang, itemSlug(lang, slug));
	if (!found) throw data(null, { status: 404 });
	if ("movedTo" in found) throw redirect(tab === "text" ? itemTextPath(lang, found.movedTo) : itemPath(lang, found.movedTo, tab), moved);
	return found.item;
}

export function itemAlternates(item: Item, tab?: ItemTab): Alternates {
	return bothLangs((lang) => itemPath(lang, item.slugs[lang], tab));
}

/** Messages of the discussion. Reviews have their own place. */
export async function discussionCount(repository: Repository, item: Item): Promise<number> {
	const [messages, uses] = await Promise.all([
		repository.messagesOf(item.id), isUsable(item) ? repository.usesOf(item.id).catch(() => []) : [],
	]);
	return messages.filter((message) => !uses.some((use) => use.messageId === message.id)).length;
}

export function management(item: Item, links: Link[], user: Profile | null) {
	const team = !!user && !!item.canManage && !isPeople(item.type);
	const remove = !isPeople(item.type) && mayDelete(item, links, user);
	return { team, remove, allowed: team || remove };
}

/** What this person can do with the stage of a page. The database decides again. */
export function stageRights(item: ItemCard, links: Link[], user: Profile | null, maintained: { id: string }[]) {
	const now = stageOf(item);
	const team = !!user && !!item.canManage;
	const leads = !!user && (team || (!item.managed && item.createdBy === user.id));
	const works = new Set([...(item.solutions ?? []), ...links.filter(link => link.verb === "needs" && link.to === item.id).map(link => link.from)]);
	const needsIt = !item.managed && links.some((link) =>
		link.verb === "needs" && link.to === item.id && maintained.some((one) => one.id === link.from));
	return {
		open: now === "request" && (leads || needsIt) && (works.size >= WORKS_TO_BUILD || !!user?.superadmin),
		undo: now === "build" && leads,
		launch: item.isMissing && now !== "closed" && team,
		close: now !== null && now !== "closed" && leads,
		reopen: now === "closed" && leads,
	};
}

export function itemTabs(lang: Lang, item: Item, messageCount: number, links: Link[], user: Profile | null): TabsData {
	const slug = item.slugs[lang];
	const editable = mayEdit(item, links, user);
	return {
		manage: management(item, links, user).allowed ? itemPath(lang, slug, "manage") : null,
		page: itemPath(lang, slug), edit: editable ? itemPath(lang, slug, "edit") : null,
		history: itemPath(lang, slug, "history"), messageCount: isPeople(item.type) && !messageCount ? null : messageCount,
	};
}

/** The list an item belongs to. */
function listOf(item: Item): PageKey {
	if (item.isMissing) return item.stage ? "builds" : "missing";
	if (isResource(item.type)) return "resources";
	if (item.type === "standard") return "standards";
	return isPeople(item.type) ? "people" : "projects";
}

export function itemCrumbs(lang: Lang, item: Item, tabLabel?: MessageKey): Crumb[] {
	const list = listOf(item);
	const ref = itemRef(lang, item);
	const own = { label: ref.title, lang: ref.titleLang };
	return [
		{ label: t(lang, `nav.${list}` as MessageKey), href: pagePath(lang, list) },
		...(tabLabel ? [{ ...own, href: ref.href }, { label: t(lang, tabLabel) }] : [own]),
	];
}

/** Looks up @handles and [[page names]] in these texts. */
export async function lookupNames(repository: Repository, lang: Lang, texts: string[]): Promise<NameLookup> {
	const names = namesIn(texts);
	if (names.length === 0) return () => undefined;
	const handles = names.filter(name => name.startsWith("@")).map(name => fold(name.slice(1)));
	const titles = names.filter(name => !name.startsWith("@"));
	const [items, mentioned] = await Promise.all([
		titles.length ? repository.itemsByTitle(titles) : [],
		handles.length ? repository.mentionedPages(handles) : [],
	]);
	return lookupIn([
		...items.flatMap(item => allFields(item).map(fields => [fields.title, itemRef(lang, item)] as const)),
		...[...mentioned].map(([handle, item]) => ["@" + handle, itemRef(lang, item)] as const),
	]);
}

/** A profile without a word or a page says nothing to someone who searches. */
export function isBareProfile({ type, text: { original } }: Item, works: number): boolean {
	return isPeople(type) && !works && !original.summary && !original.body;
}

/** Someone's name in the data that search engines read, with what they agreed to show. */
export interface Signature {
	name: string;
	href: string | null;
	organization?: boolean;
	domain?: string | null;
}

/** A message or a review, in the language of the page. */
export interface Said extends Signature {
	at: string;
	text: string;
}

export interface ItemData {
	origin: string;
	image?: string;
	/** Who wrote the request, when the page names them. */
	author?: Signature;
	/** Who the page says looks after it. */
	maintainers?: Signature[];
	communities?: string[];
	reviews?: Said[];
	messages?: Said[];
}

/** Enough to tell what a page holds without sending every text twice. */
const QUOTED = 10;

/** Only what the page itself shows: public names, chosen image and agreed domains, never account details. */
export function itemJsonLd(lang: Lang, item: ItemCard, { origin, image, author, maintainers = [], communities = [], reviews = [], messages = [] }: ItemData) {
	const { fields, lang: textLang } = localize(lang, item.text);
	const url = origin + itemPath(lang, item.slugs[lang]);
	const signature = ({ name, href, organization, domain }: Signature) => ({
		"@type": organization ? "Organization" : "Person", name, url: href ? origin + href : undefined,
		...(domain && { affiliation: { "@type": "Organization", name: domain, url: `https://${domain}` } }),
	});
	const context = { "@context": "https://schema.org", dateCreated: item.createdAt, inLanguage: textLang };
	const about = { url, image: image && origin + image, keywords: (item.type !== "person" && communities.join(", ")) || undefined };
	// Search engines only take a post with an author.
	if (item.isMissing && author) {
		return {
			"@context": "https://schema.org", "@type": "DiscussionForumPosting", headline: fields.title, ...about,
			text: markdownText([...new Set([fields.summary, fields.body, fields.goal ?? "", fields.already, fields.todo])].filter(Boolean).join("\n\n")) || fields.title,
			author: signature(author), datePublished: item.createdAt, inLanguage: textLang,
			interactionStatistic: {
				"@type": "InteractionCounter", interactionType: "https://schema.org/CommentAction", userInteractionCount: messages.length,
			},
			comment: messages.length ? messages.slice(0, QUOTED).map((one) => ({
				"@type": "Comment", author: signature(one), datePublished: one.at, text: markdownText(one.text),
			})) : undefined,
		};
	}
	const isRepository = item.type === "project" && repositoryPath(item.url ?? "") !== null;
	const type = item.isMissing ? "WebPage" : isRepository ? "SoftwareSourceCode" : ({
		code: "SoftwareSourceCode", data: "Dataset", person: "Person", organization: "Organization",
		api: "WebAPI", project: "Project", model: "CreativeWork", standard: "CreativeWork",
	} as const)[item.type];
	const details = {
		"@type": type, name: fields.title, ...about,
		description: markdownText(fields.summary || fields.body || "") || undefined,
		...(item.url && !item.isMissing ? (type === "SoftwareSourceCode" ? { codeRepository: item.url } : { sameAs: item.url }) : {}),
	};
	if (isPeople(item.type)) return { ...context, "@type": "ProfilePage", url, mainEntity: details };
	const review = reviews.length ? reviews.slice(0, QUOTED).map((one) => ({
		"@type": "Review", author: signature(one), datePublished: one.at, reviewBody: markdownText(one.text),
	})) : undefined;
	const people = maintainers.length ? maintainers.map(signature) : undefined;
	if (type === "Project") return { "@context": "https://schema.org", ...details, member: people, review };
	return {
		...context, ...details, license: (!item.isMissing && (item.license ?? item.github?.license)) || undefined, review,
		...(type === "WebAPI" ? { provider: people } : { maintainer: people }),
		...(type === "SoftwareSourceCode" && { programmingLanguage: item.github?.language ?? undefined, dateModified: item.github?.pushedAt }),
	};
}
