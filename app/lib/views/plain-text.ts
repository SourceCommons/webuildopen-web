import { socialProfile, type TeamMember } from "../domain/team";
import type { AddKind } from "./addition";
import type { Repository } from "../repository/types";
import { isPeople, isReusable, type Item, type ItemCard, type Lang, type Link, type Space, type Verb } from "../domain/types";
import { formatNumber, languageName, licenseText, type MessageKey, t, verbBefore } from "../i18n/messages";
import { communityPath, itemPath, itemTextPath, pagePath, searchTextPath } from "../i18n/paths";
import { findItems } from "./find";
import { type LinkSentence, linkSentences } from "./links-view";
import { asListMarkdown } from "./rich-text";
import { fieldKey, localize, stageText } from "./present";
import { tagRefs } from "../domain/tags";
import { isCommunity } from "../domain/spaces";
import { stageOf } from "../domain/stages";

interface Said {
	author: string;
	at: string;
	text: string;
	/** Of their confirmed email, when they agreed to show it. */
	domain?: string | null;
}

/** What surrounds an item, already in the reader's language. */
export interface Surroundings {
	neededBy: ItemCard[];
	usedBy: ItemCard[];
	/** What answers a request, the group build it belongs to, and the requests of a group build. */
	solutions: ItemCard[];
	builds: ItemCard[];
	sections: ItemCard[];
	maintainers: ItemCard[];
	team?: { owner: string; maintainer: string; contributor: string };
	communities: string[];
	topics: string[];
	sentences: LinkSentence[];
	messages?: Said[];
	reviews?: Said[];
	/** Who says they use it without a review. */
	users?: string[];
}

/** What the facts of a page say, so that no sentence repeats it. */
export function verbsInFacts(item: Item): ReadonlySet<string> {
	const hasMaintainer = !isPeople(item.type) && item.type !== "standard";
	return new Set(["verb.needs.in", "verb.uses.in", "verb.solves.in", ...(item.isMissing ? ["verb.part_of.out"] : []), ...(item.type === "build" ? ["verb.part_of.in"] : []), ...(hasMaintainer ? ["verb.maintained_by.out"] : [])]);
}

/** The items at the other end of the links of an item. */
export function linkedItems(item: Item, links: Link[], items: Map<string, ItemCard>) {
	return (verb: Verb, side: "from" | "to") =>
		links
			.filter((link) => link.verb === verb && link[side === "from" ? "to" : "from"] === item.id)
			.flatMap((link) => items.get(link[side]) ?? []);
}

export function surroundings(
	lang: Lang, item: Item, links: Link[], items: Map<string, ItemCard>, spaces: Space[], team: TeamMember[] = [],
): Surroundings {
	const linked = linkedItems(item, links, items);
	const inFacts = verbsInFacts(item);
	const members = (role: TeamMember["role"]) => team.filter(m => m.visible && m.role === role).flatMap(m => {
		const profile = m.profile && items.get(m.profile);
		if (profile) return link(localize(lang, profile.text).fields.title, itemPath(lang, profile.slugs[lang]));
		const href = socialProfile(m);
		return href && m.handle ? [link(m.handle, href)] : [];
	}).join(", ");
	return {
		neededBy: linked("needs", "from"), usedBy: linked("uses", "from"), maintainers: linked("maintained_by", "to"),
		solutions: (item as Partial<ItemCard>).solutions?.flatMap((id) => items.get(id) ?? []) ?? [],
		builds: item.isMissing ? linked("part_of", "to").filter((one) => one.type === "build") : [],
		sections: item.type === "build" ? linked("part_of", "from") : [],
		team: item.managed ? { owner: members("owner"), maintainer: members("maintainer"), contributor: members("contributor") } : undefined,
		communities: spaces.map((space) => space.names[lang]),
		topics: tagRefs(lang, item.tags, item.tagDetails).map(tag => link(tag.name, tag.href)),
		sentences: linkSentences(lang, item, links, items).filter(({ verb }) => !inFacts.has(verb)),
	};
}

/** Only the site creates headings. Keep the markup of code examples untouched. */
function markdown(text: string): string {
	const prose = text.replace(
		/^ {4}.*|(`+|~{3,})[\s\S]*?\1|\[\[([^[\]\n]+)\]\]/gm,
		(raw, _fence, name) => name ?? raw,
	);
	return prose.replace(
		/^ {4}.*|(`+|~{3,})[\s\S]*?\1|^( {0,3}(?:(?:>|(?:[-+*]|\d+[.)])(?=[ \t]))[ \t]*)*)(#{1,6}(?=[ \t]|$)|(?:=+|-+)[ \t]*$)/gm,
		(raw, _fence, prefix, heading) => heading ? prefix + "\\" + heading : raw,
	);
}
const plain = (text: string) => markdown(text).replace(/^(\s*)#/gm, "$1\\#");
const bullets = (text: string) => markdown(asListMarkdown(text));
const quoted = (text: string) => plain(text).split("\n").map((one) => `> ${one}`.trimEnd()).join("\n");
const link = (title: string, address: string) => `[${title.replace(/[[\]\\]/g, "\\$&")}](${address})`;

/** An item as Markdown: the same words as its page, for an assistant or a script. */
export function itemMarkdown(lang: Lang, item: ItemCard, around: Surroundings, origin: string): string {
	const { fields: { title, summary, body, already, todo, goal }, state, from } = localize(lang, item.text);
	const names = (items: Item[]) => items.map((one) => localize(lang, one.text).fields.title).join(", ");
	const isWork = !isPeople(item.type) && item.type !== "standard" && item.type !== "build";
	const license = item.license ?? item.github?.license;
	const said = (messages: Said[]) => messages.map(({ author, at, text, domain }) =>
		`${[author, domain && t(lang, "review.domain", { domain }), at.slice(0, 10)].filter(Boolean).join(", ")}\n\n${quoted(text)}`);
	const facts: [MessageKey, string | null][] = [
		["facts.state", stageText(lang, item)],
		["field.goal", goal ?? null],
		["facts.moved_to", item.movedUrl ?? null],
		["built.type", item.type === "person" ? null : t(lang, `tag.${item.type}`)],
		["facts.offers", item.offers?.map((type) => t(lang, `type.${type}`)).join(", ") ?? null],
		["facts.url", item.url],
		["facts.stars", item.github ? formatNumber(lang, item.github.stars) : null],
		["facts.last_commit", item.github?.pushedAt.slice(0, 10) ?? null],
		["stage.build", names(around.builds)],
		["solution.list", names(around.solutions)],
		["facts.needed_by", names(around.neededBy)],
		["facts.used_by", names(around.usedBy)],
		["team.owner", around.team?.owner ?? null],
		["team.maintainers", around.team?.maintainer ?? null],
		["team.contributors", around.team?.contributor ?? null],
		["facts.maintained_by", isWork && !around.team ? names(around.maintainers) || t(lang, "facts.nobody") : null],
		["facts.license", isWork ? (license ? licenseText(lang, license) : t(lang, item.isMissing ? "facts.license_open" : "facts.license_unknown")) : null],
		[around.communities.length === 1 ? "facts.community" : "nav.communities", around.communities.join(", ")],
		[around.topics.length === 1 ? "facts.topic" : "facts.topics", around.topics.join(", ")],
		["plain.original", state === "original" ? null : languageName(lang, from)],
		["plain.page", origin + itemPath(lang, item.slugs[lang])],
	];
	const parts: [MessageKey, string][] = [
		["build.sections", around.sections.map((one) => {
			const section = localize(lang, one.text).fields;
			return `- [${one.outcome || !one.isMissing ? "x" : " "}] ${link(section.title, `${origin}${itemTextPath(lang, one.slugs[lang])}`)}${section.goal ? ` (${t(lang, "plain.fact", { name: t(lang, "field.goal"), value: section.goal })})` : ""}`;
		}).join("\n")],
		[fieldKey(item, "already"), bullets(already)],
		[fieldKey(item, "todo"), bullets(todo)],
		["item.links", around.sentences.map(({ verb, others }) =>
			`- ${verbBefore(lang, verb, others[0]?.title ?? "")}${others.map((one) => link(one.title, `${origin}${one.href}.md`)).join(", ")}`).join("\n")],
		["review.title", [
			...said(around.reviews ?? []), around.users?.length ? t(lang, "review.users", { people: around.users.join(", ") }) : "",
		].filter(Boolean).join("\n\n")],
		["discussion.title", said(around.messages ?? []).join("\n\n")],
	];
	return [
		`# ${title}`,
		plain(summary),
		body && body !== summary ? markdown(body) : "",
		facts.flatMap(([key, value]) => (value ? [`- ${t(lang, "plain.fact", { name: t(lang, key), value })}`] : [])).join("\n"),
		...parts.flatMap(([key, text]) => (text ? [`## ${t(lang, key)}`, text] : [])),
	].filter(Boolean).join("\n\n");
}

/** The message someone gives to their own assistant to work on a request. */
export function assistantMessage(lang: Lang, item: ItemCard, around: Surroundings, origin: string): string {
	return t(lang, "assistant.message", { page: itemMarkdown(lang, item, around, origin) });
}

/** What an assistant can fill in, by kind of page. */
const SUGGESTED = {
	project: ["title", "summary", "url", "license", "communities"],
	resource: ["title", "summary", "type", "url", "license", "communities"],
	missing: ["title", "summary", "type", "communities"],
} as const;
export type SuggestedKind = keyof typeof SUGGESTED;
export const isSuggested = (kind: AddKind): kind is SuggestedKind => kind in SUGGESTED;

/** The address of a form already filled in, with each value left to replace. */
function filledAddress(lang: Lang, kind: SuggestedKind, origin: string, community = ""): string {
	const value = (name: string) => (name === "communities" && community ? encodeURIComponent(community) : "…");
	return `${origin}${pagePath(lang, "add", { kind, lang })}${SUGGESTED[kind].map((name) => `&${name}=${value(name)}`).join("")}`;
}

/** The message someone gives to the assistant that knows their work, to get their page written. */
export function writingMessage(
	lang: Lang, kind: SuggestedKind, origin: string, limits: { title: number; summary: number }, community: string,
): string {
	const fields = SUGGESTED[kind].map((name) => {
		const key: MessageKey = name === "title" || name === "summary" ? `writing.${name}.${kind}` : `writing.${name}`;
		return `- ${t(lang, "plain.fact", { name, value: t(lang, key, name === "title" || name === "summary" ? { max: limits[name] } : {}) })}`;
	});
	return t(lang, "writing.message", {
		what: t(lang, `writing.what.${kind}`), about: t(lang, `writing.about.${kind}`), which: t(lang, `writing.which.${kind}`),
		list: `${origin}/llms.txt`, address: filledAddress(lang, kind, origin),
		fields: [...fields, ...(community ? [`- ${t(lang, "writing.community", { community })}`] : [])].join("\n"),
	});
}

/** Enough for an assistant to find its way. The lists of the site hold the rest. */
const LISTED = 200;

/** The pages of the site or of a community, each with the address of its text. */
function catalogue(lang: Lang, items: ItemCard[], origin: string): [MessageKey, string[]][] {
	const line = (item: ItemCard) => {
		const { title, summary } = localize(lang, item.text).fields;
		return `- ${link(title, origin + itemTextPath(lang, item.slugs[lang]))}${summary ? `: ${plain(summary)}` : ""}`;
	};
	const list = (belongs: (item: ItemCard) => boolean) => items.filter(belongs).slice(0, LISTED).map(line);
	return [
		["nav.missing", list((item) => stageOf(item) === "request")],
		["nav.builds", list((item) => stageOf(item) === "build")],
		["nav.projects", list((item) => !item.isMissing && item.type === "project")],
		["nav.resources", list((item) => isReusable(item) || item.type === "standard")],
	];
}

const written = (lang: Lang, sections: [MessageKey, string[]][]) =>
	sections.flatMap(([key, lines]) => (lines.length > 0 ? [`## ${t(lang, key)}`, lines.join("\n")] : []));

/** What a community looks for, builds and shares, in one text. */
export async function communityMarkdown(lang: Lang, repository: Repository, space: Space, origin: string): Promise<string> {
	const name = space.names[lang];
	return [
		`# ${name}`,
		space.summaries?.[lang] ?? t(lang, "space.intro", { name }),
		`- ${t(lang, "plain.fact", { name: t(lang, "plain.page"), value: origin + communityPath(space.slugs[lang]) })}`,
		t(lang, "plain.suggest", { address: filledAddress(lang, "missing", origin, name) }),
		`- ${t(lang, "plain.fact", { name: "type", value: t(lang, "writing.type") })}`,
		...written(lang, catalogue(lang, await repository.listItems({ space: space.id }), origin)),
	].join("\n\n");
}

/** Where an assistant checks what exists, with the words to look for left to replace. */
const searchAddress = (lang: Lang, origin: string) => t(lang, "plain.search", { address: `${origin}${searchTextPath(lang, "")}…` });

/** What the site knows about a subject, and where to ask for what is missing. */
export async function searchMarkdown(lang: Lang, repository: Repository, query: string, origin: string): Promise<string> {
	const { items, close } = await findItems(repository, query);
	const sections = written(lang, catalogue(lang, items, origin));
	return [
		`# ${query ? t(lang, "search.title", { query: plain(query).replace(/\s+/g, " ") }) : t(lang, "search.button")}`,
		query ? "" : searchAddress(lang, origin),
		query && !sections.length ? t(lang, "search.none") : close ? t(lang, "search.close") : "",
		...sections,
		t(lang, "plain.suggest", { address: filledAddress(lang, "missing", origin) }),
	].filter(Boolean).join("\n\n");
}

/** What the site holds, for the assistants that look for this address (llmstxt.org). */
export async function siteMarkdown(lang: Lang, repository: Repository, origin: string): Promise<string> {
	const [spaces, items] = await Promise.all([repository.spaces(), repository.listItems({})]);
	return [
		`# ${t(lang, "site.name")}`,
		`> ${t(lang, "about.what")}`,
		t(lang, "about.why"),
		`**${t(lang, "about.tools_title")}** ${t(lang, "about.tools").replaceAll("\n", " ")}`,
		searchAddress(lang, origin),
		t(lang, "plain.how", { origin }),
		t(lang, "plain.suggest", { address: filledAddress(lang, "project", origin) }),
		...written(lang, [
			["nav.communities", spaces.filter(isCommunity).map(({ names, id, summaries }) =>
				`- ${link(names[lang], `${origin}${communityPath(id)}.md?lang=${lang}`)}${summaries?.[lang] ? `: ${summaries[lang]}` : ""}`)],
			...catalogue(lang, items, origin),
		]),
	].join("\n\n");
}

/** Markdown, that search engines leave aside: the page itself says the same. */
export function markdownResponse(text: string): Response {
	return new Response(`${text}\n`, { headers: { "Content-Type": "text/markdown; charset=utf-8", "X-Robots-Tag": "noindex" } });
}
