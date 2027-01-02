import { BUILDS, SPACES, ITEMS, LINKS, MESSAGES, PROFILES } from "~/content/demo/data";
import { freeSlug } from "../domain/slugs";
import { stageOf } from "../domain/stages";
import {
	type Item, type ItemFields, type Lang, LANGS, type Link, type Message, type Profile, type Revision, type Space,
} from "../domain/types";
import type { DemoAccount, DemoState } from "../session/demo-state";
import { translateFields, type Translator } from "../translator/types";

/** The whole demo as one visitor sees it: the shared data plus their additions. */
export interface Graph {
	state: DemoState;
	items: Map<string, Item>;
	links: Link[];
	messages: Message[];
	/** Oldest first. */
	revisions: Revision[];
	/** Former addresses, per language. */
	redirects: Record<Lang, Map<string, string>>;
	profiles: Map<string, Profile>;
	/** The busiest first, the ones that nobody uses included. */
	spaces: Space[];
}

const EMPTY_FIELDS: ItemFields = { title: "", summary: "", body: "", already: "", todo: "" };

function toIso(seconds: number): string {
	return new Date(seconds * 1000).toISOString();
}

async function seedItems(translator: Translator): Promise<Item[]> {
	return Promise.all(
		ITEMS.map(async ({ lang, fields, ...item }) => {
			const original = { ...EMPTY_FIELDS, ...fields };
			const translations = await translateFields(translator, lang, original, LANGS);
			return { ...item, text: { lang, original, translations } };
		}),
	);
}

async function seedMessages(translator: Translator): Promise<Message[]> {
	return Promise.all(
		MESSAGES.map(async ({ lang, text, ...message }) => ({
			...message,
			text: {
				lang,
				original: { text },
				translations: await translateFields(translator, lang, { text }, LANGS),
			},
		})),
	);
}

export function linkRevision(link: Link): Revision {
	return {
		id: `r-${link.id}`, itemId: link.from, otherId: link.to, verb: link.verb, origin: link.origin,
		by: link.by, at: link.at, kind: "linked",
	};
}

/** The demo counts in seconds: two gestures in the same one stay in the order of the journey. */
function rank({ kind, move }: Revision): number {
	if (kind === "built") return 2;
	if (kind !== "stage_changed") return 0;
	return move === "build" ? 1 : 3;
}

/** Replays a visitor's additions, in order, over the demonstration data. */
export async function buildGraph(state: DemoState, translator: Translator): Promise<Graph> {
	const items = new Map((await seedItems(translator)).map((item) => [item.id, item]));
	const removedSpaces = new Set(state.removedSpaces);
	for (const item of items.values()) item.spaces = item.spaces.filter(id => !removedSpaces.has(id));
	let links = [...LINKS];
	const messages = await seedMessages(translator);
	const revisions: Revision[] = [];
	const redirects: Graph["redirects"] = { fr: new Map(), en: new Map() };

	const slugFor = (lang: Lang, title: string, except?: string) =>
		freeSlug(
			title,
			(slug) =>
				redirects[lang].has(slug) ||
				[...items.values()].some((item) => item.id !== except && item.slugs[lang] === slug),
		);

	for (const added of state.items) {
		const original = {
			title: added.title, summary: added.summary, body: added.body ?? "",
			already: added.already ?? "", todo: added.todo ?? "",
		};
		items.set(added.id, {
			id: added.id, type: added.type, isMissing: added.missing, url: added.url ?? null,
			license: added.license ?? null, spaces: added.spaces, createdBy: added.by,
			createdAt: toIso(added.at),
			slugs: { fr: slugFor("fr", added.title), en: slugFor("en", added.title) },
			text: {
				lang: added.lang, original,
				translations: await translateFields(translator, added.lang, original, LANGS),
			},
		});
	}
	for (const item of items.values()) {
		revisions.push({
			id: `r-${item.id}`, itemId: item.id, by: item.createdBy, at: item.createdAt, kind: "created",
		});
	}

	for (const { item, by, at } of BUILDS) {
		const goal = items.get(item)?.text;
		revisions.push({ id: `c-${item}`, itemId: item, by, at, kind: "stage_changed", move: "build", lang: goal?.lang, after: { goal: goal?.original.goal } });
	}

	state.links.forEach((link, index) => {
		links.push({ ...link, id: `v${index + 1}`, at: toIso(link.at) });
	});
	revisions.push(...links.map(linkRevision));

	state.built.forEach((built, index) => {
		const item = items.get(built.item);
		if (!item) return;
		items.set(item.id, {
			...item, isMissing: false, stage: "live", url: built.url, type: built.type, license: built.license ?? null,
		});
		revisions.push({
			id: `b${index + 1}`, itemId: item.id, by: built.by, at: toIso(built.at), kind: "built",
			url: built.url,
		});
	});

	state.stages?.forEach((step, index) => {
		const item = items.get(step.item);
		if (!item) return;
		const { stage: _stage, outcome: _outcome, movedUrl: _movedUrl, ...plain } = item;
		const stage = item.isMissing ? step.to === "build" ? "build" : step.to === "request" ? undefined : item.stage : item.stage;
		const isOriginal = step.lang === item.text.lang || (step.lang !== "fr" && step.lang !== "en");
		const translated = item.text.translations[step.lang as Lang];
		items.set(item.id, {
			...plain, ...(stage && { stage }),
			...(step.to === "closed" && { outcome: step.outcome, ...(step.url && { movedUrl: step.url }) }),
			...(step.goal && { text: isOriginal || !translated
				? { ...item.text, original: { ...item.text.original, goal: step.goal } }
				: { ...item.text, translations: { ...item.text.translations, [step.lang as Lang]: {
					fields: { ...translated.fields, goal: step.goal }, provenance: "reviewed",
				} } } }),
		});
		revisions.push({
			id: `g${index + 1}`, itemId: item.id, by: step.by, at: toIso(step.at), kind: "stage_changed", move: step.to,
			...(step.outcome && { outcome: step.outcome }), ...(step.url && { url: step.url }),
			...(step.goal && { lang: step.lang, after: { goal: step.goal } }),
		});
	});

	state.confirmed.forEach((confirmed, index) => {
		const by = { by: confirmed.by, at: toIso(confirmed.at) };
		links = links.map((link) =>
			link.verb === "needs" && link.from === confirmed.from && link.to === confirmed.to
				? { ...link, ...by, verb: "uses", origin: "confirmed" }
				: link,
		);
		revisions.push({
			id: `c${index + 1}`, itemId: confirmed.from, otherId: confirmed.to, verb: "uses",
			origin: "confirmed", kind: "use_confirmed", ...by,
		});
	});

	state.edits.forEach((edit, index) => {
		const item = items.get(edit.item);
		if (!item || (edit.lang !== "fr" && edit.lang !== "en")) return;
		const isOriginal = edit.lang === item.text.lang;
		const before = isOriginal
			? item.text.original
			: (item.text.translations[edit.lang]?.fields ?? EMPTY_FIELDS);
		const after = { ...before, ...edit.fields };
		const slugs = { ...item.slugs };
		if (after.title !== before.title) {
			const slug = slugFor(edit.lang, after.title, item.id);
			if (slug !== slugs[edit.lang]) {
				redirects[edit.lang].set(slugs[edit.lang], item.id);
				redirects[edit.lang].delete(slug);
				slugs[edit.lang] = slug;
			}
		}
		items.set(item.id, {
			...item,
			slugs,
			text: isOriginal
				? { ...item.text, original: after }
				: {
						...item.text,
						translations: {
							...item.text.translations,
							[edit.lang]: { fields: after, provenance: "reviewed" },
						},
					},
		});
		revisions.push({
			id: `e${index + 1}`, itemId: item.id, by: edit.by, at: toIso(edit.at), kind: "text_edited",
			lang: edit.lang, before, after,
		});
	});

	state.addresses.forEach((change, index) => {
		const item = items.get(change.item);
		if (!item) return;
		const updated = { ...item, type: change.type ?? item.type, url: change.url ?? null, license: change.license ?? null };
		items.set(item.id, updated);
		if (updated.type !== item.type) revisions.push({
			id: `t${index + 1}`, itemId: item.id, by: change.by, at: toIso(change.at), kind: "type_edited",
		});
		if (updated.url !== item.url || updated.license !== item.license) revisions.push({
			id: `u${index + 1}`, itemId: item.id, by: change.by, at: toIso(change.at),
			kind: "address_edited", url: change.url ?? null,
		});
	});

	for (const [index, message] of state.messages.entries()) {
		messages.push({
			id: `n${index + 1}`, itemId: message.item, parentId: message.parentId, solution: message.solution, by: message.by, at: toIso(message.at),
			text: {
				lang: message.lang,
				original: { text: message.text },
				translations: await translateFields(translator, message.lang, { text: message.text }, LANGS),
			},
		});
	}
	const reviews = new Set(state.uses?.map((use) => use.message));
	for (const message of messages) {
		const revision = state.reworded?.[message.id];
		if (revision) {
			const { text, lang = message.text.lang } = typeof revision === "string" ? { text: revision } : revision;
			message.edited = true;
			message.text = { lang, original: { text }, translations: await translateFields(translator, lang, { text }, LANGS) };
		}
		revisions.push({
			id: `r-${message.id}`, messageId: message.id, itemId: message.itemId, by: message.by, at: message.at,
			kind: reviews.has(message.id) ? "review_added" : "message_added",
		});
	}
	state.uses?.forEach((use) => {
		if (!use.message) revisions.push({ id: `s-${use.item}-${use.by}`, itemId: use.item, by: use.by, at: toIso(use.at), kind: "use_declared" });
	});

	for (const [page, members] of Object.entries(state.teams ?? {})) {
		links = links.filter(link => link.from !== page || link.verb !== "maintained_by");
		for (const member of members) {
			if (member.profile && member.role !== "contributor") links.push({
				id: member.id, from: page, verb: "maintained_by", to: member.profile, by: member.profile,
				at: items.get(page)?.createdAt ?? "", origin: "declared",
			});
		}
	}
	revisions.sort((a, b) => a.at.localeCompare(b.at) || rank(a) - rank(b));
	messages.sort((a, b) => a.at.localeCompare(b.at));
	for (const [id, tags] of Object.entries(state.tags ?? {})) {
		const item = items.get(id);
		if (item) items.set(id, { ...item, tags: tags.ids, tagDetails: tags.details });
	}
	for (const [id, spaces] of Object.entries(state.tagged ?? {})) {
		const item = items.get(id);
		if (item) items.set(id, { ...item, spaces });
	}
	const removed = new Set(state.removed);
	const undone = new Set(state.undone);
	const stays = (...ids: (string | undefined)[]) => !ids.some((id) => id && removed.has(id));
	for (const id of removed) items.delete(id);
	const uses = (id: string) => [...items.values()].filter((item) => item.spaces.includes(id)).length;
	const efforts = (id: string) => [...items.values()].filter((item) => item.spaces.includes(id) && stageOf(item) !== null).length;
	const added: typeof SPACES = (state.spaces ?? []).map(({ id, name }) => ({ id, slugs: { fr: id, en: id }, names: { fr: name, en: name } }));
	const canDelete = (id: string) => state.user === "emile" || Boolean(state.user &&
		state.spaces?.some(space => space.id === id && space.by === state.user) &&
		![...items.values()].some(item => item.spaces.includes(id) && item.createdBy !== state.user));
	const canName = (id: string) => Boolean(state.user) && (state.user === "emile" || !!state.spaces?.some(space => space.id === id && space.by === state.user));
	const canManage = (id: string) => canName(id) || Boolean(state.user && ((state.admins?.[id]?.includes(state.user) && state.members?.some(member => member.space === id && member.by === state.user))));
	const spaces = [...SPACES.filter(space => !removedSpaces.has(space.id)), ...added].map((space) => ({
		canDelete: canDelete(space.id), canManage: canManage(space.id), canName: canName(space.id), efforts: efforts(space.id),
		...space, ...(state.described?.[space.id] && { summaries: state.described[space.id] }), uses: uses(space.id), members: state.members?.filter((member) => member.space === space.id).length ?? 0,
	})).toSorted((a, b) => b.uses - a.uses);
	const profiles = new Map(PROFILES.map((profile) => [
		profile.id, { ...profile, drawing: state.drawings?.[profile.id as DemoAccount] ?? null },
	]));
	return {
		state, items, redirects, profiles, spaces,
		links: links.filter((link) => stays(link.from, link.to) && !undone.has(link.id)),
		messages: messages.filter((message) => stays(message.itemId) && !undone.has(message.id)),
		revisions: revisions.filter((revision) => stays(revision.itemId, revision.otherId)
			&& (revision.verb !== "maintained_by" || !state.teams?.[revision.itemId]
				|| state.teams[revision.itemId]?.some(m => m.profile === revision.otherId && m.visible && m.role !== "contributor"))),
	};
}
