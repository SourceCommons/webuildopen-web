import { changedFields, mayDelete, mayEdit, withCurrent } from "../domain/edits";
import { demoRatings } from "./demo-ratings";
import {demoSurveys} from "./demo-surveys";
import { demoExpert, demoExperts } from "./demo-experts";
import { RELIEF } from "~/content/demo/relief";
import { stageOf } from "../domain/stages";
import { tasksOf } from "../domain/tasks";
import type { Invitation } from "../domain/team";
import { DomainError } from "../domain/errors";
import { DEMO_LIMITS } from "../domain/limits";
import { checkLink } from "../domain/links";
import { allFields, byInterest, duplicateIds, searchItems, similarItems } from "../domain/search";
import { findSpace } from "../domain/spaces";
import { fold, slugify } from "../domain/text";
import { type Item, type ItemCard, otherLang, LANGS, EMPTY_STATS, type Revision, isPeople, isUsable, type Verb, type WritingLang } from "../domain/types";
import type { DemoAccount, DemoState } from "../session/demo-state";
import type { Session } from "../session/session";
import { namesIn } from "../views/rich-text";
import { localize } from "../views/present";
import { translateFields, type Translator } from "../translator/types";
import { buildGraph, type Graph } from "./demo-graph";
import { type ItemFilter, matches, type NewItem, type Repository } from "./types";

function countProjects(graph: Graph, verb: "needs" | "uses", itemId: string): number {
	const projects = new Set(
		graph.links
			.filter((link) => link.verb === verb && link.to === itemId)
			.map((link) => link.from)
			.filter((id) => graph.items.get(id)?.type === "project"),
	);
	return projects.size;
}

/** The pages that start from this link, or lead to it, in the order they were linked. */
const linkedTo = (graph: Graph, verb: Verb, to: string): Item[] =>
	graph.links.flatMap((link) => (link.verb === verb && link.to === to && graph.items.get(link.from)) || []);

const solutions = (graph: Graph, item: string) =>
	[...new Set(linkedTo(graph, "solves", item).filter((work) => isUsable(work) && !work.outcome).map(({ id }) => id))];

/** The open group build that a request belongs to. */
const buildOf = (graph: Graph, request: string): Item | undefined =>
	graph.links.flatMap((link) => (link.verb === "part_of" && link.from === request && graph.items.get(link.to)) || [])
		.find((item) => item.type === "build" && !item.outcome);

/** The whole team of a group build takes care of its sections, contributors included. */
const worksOn = (graph: Graph, build: Item | undefined): boolean => {
	const { user } = graph.state;
	return !!user && build?.type === "build" && (user === "emile" || membersOf(graph, build.id).some((member) => member.profile === user));
};

/** What a group build adds to a card, for itself and for its sections. */
const building = (graph: Graph, item: Item) => {
	if (item.type === "build") {
		const sections = linkedTo(graph, "part_of", item.id);
		const needing = new Set(sections.flatMap((one) => linkedTo(graph, "needs", one.id).map(({ id }) => id)));
		return {
			canArrange: worksOn(graph, item), neededBy: needing.size,
			solutions: [...new Set(sections.flatMap(one => solutions(graph, one.id)))],
			sections: sections.length, sectionsDone: sections.filter((one) => one.outcome ? one.outcome === "solved" : !one.isMissing).length,
			sectionsClosed: sections.filter((one) => one.outcome && one.outcome !== "solved").length,
		};
	}
	const build = buildOf(graph, item.id);
	return build ? { buildId: build.id, canArrange: worksOn(graph, build) } : {};
};

const card = (graph: Graph, item: Item): ItemCard => {
	const choices = graph.state.reactions?.[item.id] ?? {};
	const stats = { ...EMPTY_STATS, visits: graph.state.visits?.[item.id] ?? 0,
		mine: graph.state.user ? choices[graph.state.user] ?? null : null };
	for (const choice of Object.values(choices)) if (choice) stats[choice]++;
	return { ...item, stats,
		...(item.type==="build" && !item.outcome && (graph.state.experts?.[item.id]?.settings.open ?? true) && {openCall:true}),
		...(item.type==="person" && demoExpert(graph.state,item.id) && {expertise:graph.state.expertFields?.[item.id] ?? []}),
		managed: hasMaintainer(graph, item.id), verified: item.type === "person" && graph.profiles.has(item.id),
		canManage: graph.state.user === "emile" || graph.links.some(link => link.verb === "maintained_by" && link.from === item.id && link.to === graph.state.user),
		solutions: item.isMissing ? solutions(graph, item.id) : [],
		neededBy: countProjects(graph, "needs", item.id),
		usedBy: countProjects(graph, "uses", item.id),
		users: graph.state.uses?.filter((use) => use.item === item.id).length ?? 0,
		...building(graph, item),
	};
};

const requireItem = (graph: Graph, id: string): Item => {
	const item = graph.items.get(id);
	if (!item) throw new DomainError("error.item.unknown");
	return item;
};

const hasMaintainer = (graph: Graph, itemId: string): boolean =>
	graph.links.some((link) => link.verb === "maintained_by" && link.from === itemId);

const now = () => Math.floor(Date.now() / 1000);

const checkLinkCount = (state: DemoState) => {
	if (state.links.length >= DEMO_LIMITS.links) {
		throw new DomainError("error.demo.links", { max: DEMO_LIMITS.links });
	}
};

const checkEditCount = (state: DemoState) => {
	if (state.edits.length + state.addresses.length + Object.keys(state.tagged ?? {}).length + Object.keys(state.tags ?? {}).length >= DEMO_LIMITS.edits) {
		throw new DomainError("error.demo.edits", { max: DEMO_LIMITS.edits });
	}
};

const cards = (graph: Graph, filter: ItemFilter = {}) =>
	[...graph.items.values()].filter((item) => matches(item, filter)).map((item) => card(graph, item));

/** Finds the spaces that these names mean, and adds the missing ones to the state. */
const withSpaces = (graph: Graph, state: DemoState, names: string[]): { state: DemoState; ids: string[] } => {
	const added = [...(state.spaces ?? [])];
	const ids = names.map((name) => {
		const id = findSpace(graph.spaces, name)?.id ?? slugify(name);
		if (![...graph.spaces, ...added].some((space) => space.id === id)) added.push({ id, name, by: state.user });
		return id;
	});
	return { state: { ...state, ...(added.length > 0 ? { spaces: added } : {}) }, ids: [...new Set(ids)] };
};

type Members = NonNullable<DemoState["teams"]>[string];
const membersOf = (graph: Graph, page: string): Members => graph.state.teams?.[page] ??
	graph.links.filter(link => link.verb === "maintained_by" && link.from === page).map(link => ({
		id: link.id, profile: link.to, role: "owner", visible: true, network: null, identifier: null,
	}));
function assignOwner(members: Members, target: Members[number]) {
	if (!target.profile && target.network !== "github" && target.network !== "x")
		throw new DomainError("error.team.unverified");
	const pending = members.find(m => m.role === "owner" && !m.profile);
	if (pending) cancelTransfer(members, pending);
	if (!target.profile && target.role !== "owner" && members.includes(target))
		target.prior = { role: target.role, visible: target.visible };
	const owner = members.find(m => m.role === "owner");
	if (owner) {
		if (!target.profile) target.previous = { id: owner.id, visible: owner.visible };
		owner.role = "maintainer";
		owner.visible = false;
	}
	target.role = "owner";
	target.visible = true;
}

function restoreOwner(members: Members, canceled: Members[number]) {
	const managers = members.filter(m => m.profile && m.role === "maintainer");
	const owner = managers.find(m => m.id === canceled.previous?.id) ?? managers[0];
	if (!owner) throw new DomainError("error.team.last_manager");
	owner.role = "owner";
	if (owner.id === canceled.previous?.id) owner.visible = canceled.previous.visible;
}

function cancelTransfer(members: Members, pending: Members[number]) {
	restoreOwner(members, pending);
	if (pending.prior) {
		pending.role = pending.prior.role;
		pending.visible = pending.prior.visible;
		delete pending.previous;
		delete pending.prior;
	} else members.splice(members.indexOf(pending), 1);
}

const invitations = (graph: Graph): Invitation[] => {
	const { user } = graph.state;
	return Object.entries(graph.state.teams ?? {}).flatMap(([page, members]) =>
		members.flatMap(({ id, role, visible, network, identifier }) =>
			user && graph.items.has(page) && network && identifier === user
				? [{ id, role, page, visible }] : []));
};

/** The group build of the demo that has a drawing behind its title. */
const DRAWN_BUILD = "shared-old-map";

/** Both accounts of the demo have an address there. */
const DEMO_DOMAIN = "example.org";

// Seeded pages need the same UUIDs in every demo session.
async function demoIds(item: Item, saved?: string[]) {
	if (saved) return saved;
	return Promise.all((tasksOf(item.text.original.todo) ?? []).map(async ({ place }) => {
		const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(item.id + ":" + place));
		const hex = [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, "0")).join("");
		return hex.slice(0,8) + "-" + hex.slice(8,12) + "-8" + hex.slice(13,16) + "-a" + hex.slice(17,20) + "-" + hex.slice(20,32);
	}));
}

async function editedIds(item: Item, todo: string, lang: "fr" | "en", saved?: string[]) {
	const ids = await demoIds(item, saved);
	const before = tasksOf(withCurrent(item, lang, {}).todo) ?? [];
	const after = tasksOf(todo) ?? [];
	const unused = new Set(before.map((_, index) => index));
	const assigned = after.map(({ label }) => {
		const index = before.findIndex((task, i) => unused.has(i) && task.label === label);
		unused.delete(index);
		return ids[index];
	});
	const remaining = before.length === after.length ? [...unused].map(i => ids[i]) : [];
	return assigned.map(id => id ?? remaining.shift() ?? crypto.randomUUID());
}

/** Demonstration data, plus what this visitor keeps in their own cookie. */
export function createDemoRepository(session: Session, translator: Translator): Repository {
	let cached: Promise<Graph> | null = null;
	const load = () => {
		cached ??= buildGraph(session.demo, translator);
		return cached;
	};

	/** The signed-in person: who signs a change, and their own page. */
	const requireUser = (graph: Graph) => {
		const user = session.demo.user;
		const pageId = user && graph.profiles.get(user)?.itemId;
		if (!user || !pageId) throw new DomainError("error.signed_out");
		return { user, pageId };
	};

	const changePrivate = async (partner: string, id: string, text?: string, lang?: WritingLang) => {
		const { user } = requireUser(await load());
		const direct = session.demo.direct ?? [];
		const target = direct.find((m) => m.by === user && m.recipient === partner && m.id === id);
		if (!target) throw new DomainError("error.message.unknown");
		await save({ ...session.demo, direct: text === undefined
			? direct.filter((m) => m !== target)
			: direct.map((m) => m === target ? { ...m, text, lang: lang ?? m.lang, edited: true } : m) });
	};

	const maintains = (graph: Graph, itemId: string): boolean => {
		const user = session.demo.user;
		const pageId = user && graph.profiles.get(user)?.itemId;
		return graph.links.some(
			(link) => link.verb === "maintained_by" && link.from === itemId && link.to === pageId,
		);
	};

	/** In the demo, Émile is the superadmin: every page is open to them, without joining the teams. */
	const manages = (graph: Graph, itemId: string): boolean => session.demo.user === "emile" || maintains(graph, itemId);

	/** Who moves a page along: its team, or its author while it has no team. */
	const leads = (graph: Graph, item: Item): boolean =>
		manages(graph, item.id) || (item.createdBy === session.demo.user && !hasMaintainer(graph, item.id));

	/** What others did around the pages of the signed-in person, or where they wrote. */
	const newsOf = (graph: Graph) => {
		const { user } = session.demo;
		if (!user) return [];
		const onTeam = new Set([...graph.items.values()].filter((item) => item.type === "build" && membersOf(graph, item.id).some((one) => one.profile === user))
			.flatMap((build) => [build.id, ...linkedTo(graph, "part_of", build.id).map(({ id }) => id)]));
		const isMine = (id?: string) => !!id && (maintains(graph, id) || graph.items.get(id)?.createdBy === user || onTeam.has(id));
		const wrote = new Set(graph.messages.filter((message) => message.by === user).map((message) => message.itemId));
		const needed = new Set(graph.links.filter((link) => link.verb === "needs" && isMine(link.from)).map((link) => link.to));
		const messages = new Map(graph.messages.map(m => [m.id, m]));
		const profile = graph.profiles.get(user)?.itemId;
		const handles = new Set<string>();
		if (profile) {
			handles.add("@" + graph.items.get(profile)?.slugs.fr);
			for (const [slug, page] of graph.redirects.fr) if (page === profile) handles.add("@" + slug);
		}
		const mentioned = (texts: string[]) => namesIn(texts).some(name => handles.has(fold(name)));
		const pageMentions = new Map<string, string>();
		for (const change of graph.revisions) {
			if (change.kind === "created") {
				const page = graph.state.items.find(i => i.id === change.itemId);
				if (page && mentioned([page.title, page.summary, page.body ?? "", page.already ?? "", page.todo ?? ""])) pageMentions.set(change.itemId, change.id);
			}
			if (change.kind === "text_edited" && change.after) {
				if (!mentioned(Object.values(change.after))) pageMentions.delete(change.itemId);
				else if (!pageMentions.has(change.itemId)) pageMentions.set(change.itemId, change.id);
			}
		}
		return graph.revisions.flatMap((one): Revision[] => {
			if (one.by === user) return [];
			const message = one.messageId && messages.get(one.messageId);
			if (one.messageId && !message) return [];
			if (message && message.parentId && messages.get(message.parentId)?.by === user) return [{ ...one, reason: "reply" }];
			if ((message && mentioned([message.text.original.text])) || pageMentions.get(one.itemId) === one.id) {
				return [{ ...one, reason: "mention" }];
			}
			const follows = one.kind === "created" ? false : isMine(one.itemId) || isMine(one.otherId) ||
				((one.kind === "message_added" || one.kind === "built" || one.kind === "stage_changed") && wrote.has(one.itemId)) ||
				((one.kind === "built" || one.kind === "stage_changed") && needed.has(one.itemId)) ||
				(one.verb === "solves" && needed.has(one.otherId ?? ""));
			return follows ? [one] : [];
		}).toReversed();
	};

	/** Saves a new state, then rebuilds the graph to check it still holds. */
	const save = async (state: DemoState): Promise<Graph> => {
		const graph = await buildGraph(state, translator);
		await session.setDemo(state);
		cached = Promise.resolve(graph);
		return graph;
	};

	const addLinks = (
		graph: Graph, state: DemoState, links: { from: string; verb: Verb; to: string }[],
	): DemoState => {
		const { user } = requireUser(graph);
		return {
			...state,
			links: [
				...state.links,
				...links.map((link) => ({ ...link, origin: "declared" as const, by: user, at: now() })),
			],
		};
	};

	const saveTeam = async (page: string, members: Members) => {
		await save({ ...session.demo, teams: { ...session.demo.teams, [page]: members } });
	};

	const sampleId = "97b7531b-9bc0-4f43-b276-34bd8c936642";
	const sample = () => session.demo.user !== "emile" ? null : session.demo.agentDraft === undefined ? {
		revision: sampleId, hold:undefined,
		content: { ownerNetwork: "github" as const, ownerHandle: "atlas-team", title: "Pocket Atlas", lang: "en" as const, summary: "Read maps offline.", type: "project" as const,
			isMissing: false, spaces: ["Maps"], license: "MIT", url: null, body: "", already: "", todo: "" },
	} : session.demo.agentDraft;

	return {
		ratings: demoRatings(session, async (id) => {
			const graph = await load();
			const item = requireItem(graph, id);
			return { manager: manages(graph, id), team: maintains(graph, id), project: item.type === "project" && !item.isMissing };
		}),
		surveys:demoSurveys(session,async id=>{
			const graph=await load();
			const item=requireItem(graph,id);
			if (!item.isMissing || item.type==="build") throw new DomainError("error.item.unknown");
			const parent=buildOf(graph,id);
			return {manager:leads(graph,item) || !!parent && manages(graph,parent.id),closed:!!item.outcome};
		}),
		experts: demoExperts(session, async id => {
			const graph = await load();
			const item = requireItem(graph, id);
			if (item.type !== "build") throw new DomainError("error.item.unknown");
			return { manager: manages(graph, id), member: worksOn(graph, item), closed: !!item.outcome };
		}),
		async draftInbox() {
			return session.demo.user === "emile" ? { accepting: false, count: sample() ? 1 : 0 } : null;
		},
		async setDraftKey() { throw new DomainError("error.edit.not_yours"); },
		async unassignedProjects() {
			if (session.demo.user !== "emile") return [];
			return cards(await load(), { types: ["project"] }).filter(item => !item.spaces.length);
		},
		async assignProject(itemId, names) {
			if (session.demo.user !== "emile") throw new DomainError("error.edit.not_yours");
			const graph = await load();
			const item = graph.items.get(itemId);
			if (item?.type !== "project" || item.spaces.length) throw new DomainError("error.project.assigned");
			if (!names.length) throw new DomainError("error.spaces.required");
			const { state, ids } = withSpaces(graph, session.demo, names);
			await save({ ...state, tagged: { ...state.tagged, [itemId]: ids } });
		},
		async listDrafts() {
			const draft = sample();
			return draft ? [{ id: sampleId, hold_id:draft.hold?.id, title: draft.content.title, summary: draft.content.summary, lang: draft.content.lang,
				revision: draft.revision, image_source: null, ownerNetwork: draft.content.ownerNetwork,
				ownerHandle: draft.content.ownerHandle, type: draft.content.type, isMissing: draft.content.isMissing, created: new Date().toISOString() }] : [];
		},
		async holdProject(id, revision, assignment) {
			const draft = sample();
			if (id !== sampleId || !draft || draft.content.isMissing || draft.revision !== revision) throw new DomainError("error.draft.changed");
			if (assignment?.request && !requireItem(await load(),assignment.request).isMissing) throw new DomainError("error.item.unknown");
			await session.setDemo({ ...session.demo, agentDraft:{...draft, revision:crypto.randomUUID(),
				hold:assignment ? { ...assignment, id:crypto.randomUUID() } : undefined } });
		},
		async heldProjects(request, preview) {
			const draft = session.demo.agentDraft;
			const hold = draft?.hold;
			if (!draft || !hold || (preview ? preview !== hold.id : !request || request !== hold.request)) return [];
			const { title, summary, url, body, lang } = draft.content;
			const user = session.demo.user;
			const eligible = !!user && hold.identifier === (hold.network === "email" ? user + "@example.org" : user);
			return [{ id:hold.id, request:hold.request, title, summary, url, body, lang, network:hold.network, eligible }];
		},
		async claimProject(id) {
			const draft = session.demo.agentDraft;
			if (!draft?.hold || !(await this.heldProjects(null,id))[0]?.eligible) throw new DomainError("error.draft.owner");
			const {ownerHandle:_handle, ownerNetwork:_network, ...item} = draft.content;
			const page = await this.publish({ item, maintain:true, forRequest:draft.hold.request ?? undefined });
			await session.setDemo({ ...session.demo, agentDraft:null });
			return page;
		},
		async getDraft(id) {
			const draft = sample();
			return id === sampleId && draft ? { id, ...draft } : null;
		},
		async saveDraft(id, revision, content) {
			if (id !== sampleId || revision !== sample()?.revision) throw new DomainError("error.draft.changed");
			await session.setDemo({ ...session.demo, agentDraft: { revision: crypto.randomUUID(), content, hold:sample()?.hold } });
		},
		async draftImage() { return null; },
		async removeDraftImage() { throw new DomainError("error.draft.changed"); },
		async recentRefusals() {
			return session.demo.user === "emile" && session.demo.draftRefusal ? [session.demo.draftRefusal] : [];
		},
		async rejectDraft(id, revision, reason) {
			const draft = sample();
			if (id !== sampleId || !draft || revision !== draft.revision) throw new DomainError("error.draft.changed");
			await session.setDemo({ ...session.demo, agentDraft: null,
				draftRefusal: { id, title: draft.content.title, rejected_at: new Date().toISOString(), reason } });
		},
		async approveDraft(id, revision, selection) {
			const draft = sample();
			if (id !== sampleId || !draft || revision !== draft.revision) throw new DomainError("error.draft.changed");
			const initial = session.demo;
			try {
				await session.setDemo({ ...initial, agentDraft: null });
				const { ownerNetwork, ownerHandle, ...fields } = draft.content;
				const item = await this.publish({ item: { ...fields, ...(selection && { tags: selection }) }, maintain: true });
				await this.changeTeam(item.id, { member: null, operation: "owner", network: ownerNetwork, identifier: ownerHandle });
				return item;
			} catch (error) {
				await session.setDemo(initial);
				throw error;
			}
		},
		async team(page) {
			const graph = await load();
			return membersOf(graph, page).filter(m => manages(graph, page) || (m.visible && m.network !== "email" && m.network !== "site"))
				.map(({ identifier, previous: _previous, prior: _prior, ...m }) => ({
					...m, handle: !identifier || m.network === "email" ? null
						: "@" + (m.network === "site" ? graph.items.get(identifier)?.text.original.title : identifier),
				}));
		},

		async changeTeam(page, change) {
			const graph = await load();
			if (!manages(graph, page)) throw new DomainError("error.edit.not_yours");
			const members = membersOf(graph, page).map(m => ({ ...m }));
			const { operation } = change;
			if (change.member === null) {
				if (operation === "owner" && (change.network === "email" || change.network === "site")) throw new DomainError("error.team.owner_handle");
				if (change.network === "site" && members.some(m => m.profile === change.identifier)) throw new DomainError("error.team.member");
				if (members.filter(m => m.network).length >= 100) throw new DomainError("error.team.limit");
				// Only the two fictional demo addresses exist. Never put a typed email in a cookie.
				const identifier = change.network !== "email" ? change.identifier
					: ["emile", "ruth"].find(name => change.identifier === name + "@example.org") ?? crypto.randomUUID();
				if (members.some(m => m.network === change.network && m.identifier === identifier))
					throw new DomainError("error.team.duplicate");
				const member: Members[number] = { id: crypto.randomUUID(), profile: null, network: change.network,
					identifier, role: change.operation === "owner" ? "contributor" : change.operation, visible: operation === "contributor" };
				if (operation === "owner") assignOwner(members, member);
				members.push(member);
			} else {
				const member = members.find(m => m.id === change.member);
				if (!member) throw new DomainError("error.team.changed");
				if (member.profile && member.role === "maintainer" && (operation === "remove" || operation === "contributor")
					&& !members.some(m => m !== member && m.profile && m.role !== "contributor"))
					throw new DomainError("error.team.last_manager");
				if (operation === "show" || operation === "hide") member.visible = operation === "show";
				else if (operation === "cancel") {
					if (member.role !== "owner" || member.profile) throw new DomainError("error.team.changed");
					cancelTransfer(members, member);
				} else if (member.role === "owner" || (!member.profile && operation === "maintainer")) throw new DomainError("error.team.changed");
				else if (operation === "remove") members.splice(members.indexOf(member), 1);
				else if (operation === "owner") assignOwner(members, member);
				else {
					member.role = operation;
					member.visible = operation !== "maintainer";
				}
			}
			await saveTeam(page, members);
		},

		async invitations() { return invitations(await load()); },

		async answerTeam(invitation, accept) {
			const graph = await load();
			const { user } = requireUser(graph);
			const match = invitations(graph).find(m => m.id === invitation.id && m.role === invitation.role && m.visible === invitation.visible);
			if (!match) throw new DomainError("error.team.changed");
			const members = membersOf(graph, match.page).map(m => ({ ...m }));
			const other = members.filter(m => m.id !== match.id && !(accept && match.role === "owner" && m.profile === user));
			if (!accept && match.role === "owner") restoreOwner(other, members.find(m => m.id === match.id)!);
			if (accept && !other.some(m => m.profile === user)) other.push({
				id: match.id, profile: user, visible: match.visible, role: match.role, network: null, identifier: null,
			});
			await saveTeam(match.page, other);
		},

		async visit(item) {
			const state = session.demo;
			const opened = Date.now();
			const last = state.viewedAt?.[item];
			if (last !== undefined && opened - last < 60_000) return state.visits?.[item] ?? 0;
			const count = (state.visits?.[item] ?? 0) + 1;
			const recent = Object.fromEntries(Object.entries(state.viewedAt ?? {}).filter(([, at]) => opened - at < 60_000));
			await save({ ...state, visits: { ...state.visits, [item]: count }, viewedAt: { ...recent, [item]: opened } });
			return count;
		},

		async react(item, choice) {
			const graph = await load();
			const { user } = requireUser(graph);
			if (isPeople(requireItem(graph, item).type)) throw new DomainError("error.item.unknown");
			const state = session.demo;
			const choices = { ...state.reactions?.[item] };
			if (choice) choices[user] = choice;
			else delete choices[user];
			await save({ ...state, reactions: { ...state.reactions, [item]: choices } });
		},

		async findItem(lang, slug) {
			const graph = await load();
			const items = [...graph.items.values()];
			const found = items.find((item) => item.slugs[lang] === slug);
			if (found) return { item: card(graph, found) };
			const former = graph.redirects[lang].get(slug);
			// The address of the other language also leads to the right page.
			const moved = former
				? graph.items.get(former)
				: items.find((item) => item.slugs[otherLang(lang)] === slug);
			return moved ? { movedTo: moved.slugs.en } : null;
		},

		async getItems(ids) {
			const graph = await load();
			const found = new Map<string, ItemCard>();
			for (const id of ids) {
				const item = graph.items.get(id);
				if (item) found.set(id, card(graph, item));
			}
			return found;
		},

		async tagProjects() {
			return cards(await load(), { missing: false, stage: "any" }).flatMap(item =>
				item.tags?.length ? [{ id: item.id, tags: item.tags, texts: allFields(item) }] : []);
		},

		async listItems(filter) {
			const found = cards(await load(), filter);
			return byInterest(filter.newest ? found.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, filter.newest) : found);
		},

		async searchItems(query, autocomplete) {
			const all = cards(await load());
			if (autocomplete) {
				const byTitle = all.filter((item) => allFields(item).some((fields) => fold(fields.title).includes(fold(query))));
				if (byTitle.length) return byTitle;
			}
			return searchItems(all, query);
		},

		async duplicateItems(title, types) {
			const items = cards(await load()).filter((item) => types.includes(item.type));
			const titles = items.flatMap(item => allFields(item).map(fields => ({ id: item.id, title: fields.title })));
			const byId = new Map(items.map(item => [item.id, item]));
			return duplicateIds(title, titles).map(id => byId.get(id)!);
		},

		async similarItems(title, filter) {
			return similarItems(cards(await load(), filter), title);
		},

		async itemsByTitle(titles) {
			const wanted = new Set(titles.map(fold));
			return cards(await load()).filter((item) =>
				allFields(item).some((fields) => wanted.has(fold(fields.title))),
			);
		},

		async mentionSuggestions(query, peopleOnly) {
			const wanted = fold(query);
			const rank = (item: Item) => Math.min(...allFields(item).map(({ title }) => {
				const name = fold(title);
				return name === wanted ? 0 : name.startsWith(wanted) ? 1 : name.includes(wanted) ? 2 : 3;
			}));
			return cards(await load()).filter(item => rank(item) < 3 && (!peopleOnly || item.type === "person"))
				.toSorted((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt)).slice(0, 8);
		},

		async mentionedPages(handles) {
			const graph = await load();
			const bySlug = new Map(graph.redirects.fr);
			for (const item of graph.items.values()) bySlug.set(item.slugs.fr, item.id);
			const found = new Map<string, ItemCard>();
			for (const handle of handles) {
				const item = graph.items.get(bySlug.get(handle) ?? "");
				if (item) found.set(handle, card(graph, item));
			}
			return found;
		},

		async mentionsOf(target) {
			const graph = await load();
			const handles = new Set(["@" + requireItem(graph, target).slugs.fr]);
			for (const [slug, id] of graph.redirects.fr) if (id === target) handles.add("@" + slug);
			const includesMention = (texts: string[]) => namesIn(texts).some(name => handles.has(fold(name)));
			const pages = [...graph.items.values()].filter(item => item.id !== target && includesMention(
				allFields(item).flatMap(f => [f.title, f.summary, f.body, f.already, f.todo]),
			)).toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
			const discussions = new Map<string, string>();
			for (const message of graph.messages.toReversed()) {
				if (!discussions.has(message.itemId) && includesMention([message.text.original.text])) {
					discussions.set(message.itemId, message.id);
				}
			}
			return [
				...pages.map(item => ({ itemId: item.id, messageId: null })),
				...[...discussions].map(([itemId, messageId]) => ({ itemId, messageId })),
			];
		},

		async linksOf(ids) {
			const graph = await load();
			return graph.links.filter((link) => (ids.includes(link.from) || ids.includes(link.to))
				&& (link.verb !== "maintained_by" || membersOf(graph,link.from).some(m => m.profile === link.to && m.visible)));
		},

		async taskIds(items) {
			const graph = await load();
			return Object.fromEntries(await Promise.all(items.map(async id =>
				[id, await demoIds(requireItem(graph, id), graph.state.taskIds?.[id])] as const)));
		},

		async messageTasks(ids) {
			const wanted = new Set(ids);
			return new Map((await load()).messages.flatMap(m => m.taskId && wanted.has(m.id) ? [[m.id, m.taskId] as const] : []));
		},

		async messagesOf(itemId, taskId) {
			return (await load()).messages.filter(message => message.itemId === itemId && message.taskId === taskId);
		},

		async messageVotes(itemId) {
			const graph = await load();
			const { user, messageVotes } = graph.state;
			return new Map(graph.messages.filter(m => m.itemId === itemId).map(({ id }) => {
				const voters = messageVotes?.[id] ?? [];
				return [id, { total: voters.length, mine: !!user && voters.includes(user) }];
			}));
		},

		async voteMessage(messageId, enabled) {
			const graph = await load();
			const { user } = requireUser(graph);
			const message = graph.messages.find(m => m.id === messageId);
			if (!message || isPeople(requireItem(graph, message.itemId).type)) throw new DomainError("error.message.unknown");
			const state = session.demo;
			const messageVotes = { ...state.messageVotes };
			const voters = new Set(messageVotes[messageId]);
			if (enabled) voters.add(user);
			else voters.delete(user);
			if (voters.size) messageVotes[messageId] = [...voters];
			else delete messageVotes[messageId];
			await save({ ...state, messageVotes });
			return { total: voters.size, mine: voters.has(user) };
		},

		async historyOf(itemId) {
			return (await load()).revisions
				.filter((revision) => revision.itemId === itemId || revision.otherId === itemId)
				.toReversed();
		},

		async recentChanges(limit) {
			return (await load()).revisions.slice(-limit).toReversed();
		},

		async lastChanges() {
			return new Map((await load()).revisions.map(({ itemId, at }) => [itemId, at]));
		},

		async news(limit) {
			return newsOf(await load()).slice(0, limit);
		},

		async unreadNews() {
			const { user, newsSeen } = session.demo;
			const seen = (user && newsSeen?.[user]) ?? 0;
			return [...await this.experts.news(), ...await this.ratings.news()].filter(one => Date.parse(one.stamp) > seen * 1000).length + invitations(await load()).length + newsOf(await load()).filter((one) => Date.parse(one.at) > seen * 1000).length;
		},

		async markNewsRead() {
			const { user } = requireUser(await load());
			const newsSeen: Partial<Record<DemoAccount, number>> = { ...session.demo.newsSeen, [user]: now() };
			await save({ ...session.demo, newsSeen });
		},

		async spaces(ids) {
			return (await load()).spaces.filter((space) => (space.uses > 0 || space.canDelete) && (!ids || ids.includes(space.id)));
		},

		async findSpace(slug) {
			return (await load()).spaces.find((space) => (space.uses > 0 || space.canDelete) && Object.values(space.slugs).includes(slug)) ?? null;
		},

		async profiles(ids) {
			const { profiles } = await load();
			return new Map([...profiles].filter(([id]) => ids.includes(id)));
		},

		async spacesOf(profileId) {
			return (session.demo.members ?? []).filter((member) => member.by === profileId).map((member) => member.space);
		},

		async deleteSpace(spaceId) {
			const graph = await load();
			requireUser(graph);
			if (!graph.spaces.some(space => space.id === spaceId && space.canDelete)) throw new DomainError("error.space.delete");
			const state = session.demo;
			const without = (ids: string[]) => ids.filter(id => id !== spaceId);
			await save({
				...state,
				removedSpaces: [...new Set([...(state.removedSpaces ?? []), spaceId])],
				spaces: state.spaces?.filter(space => space.id !== spaceId),
				members: state.members?.filter(member => member.space !== spaceId),
				items: state.items.map(item => ({ ...item, spaces: without(item.spaces) })),
				tagged: Object.fromEntries(Object.entries(state.tagged ?? {}).map(([id, ids]) => [id, without(ids)])),
			});
		},

		async describeSpace(spaceId, summaries) {
			const graph = await load();
			if (!graph.spaces.some(space => space.id === spaceId && space.canManage)) throw new DomainError("error.space.manage");
			await save({ ...session.demo, described: { ...session.demo.described, [spaceId]: summaries } });
		},

		async membersOf(spaceId) {
			const { members = [], admins } = session.demo;
			return members.filter((member) => member.space === spaceId)
				.map(({ by }) => ({ id: by, admin: admins?.[spaceId]?.includes(by) ?? false }));
		},

		async nameSpaceAdmin(spaceId, member, named) {
			const { user } = requireUser(await load());
			const { members, admins, spaces } = session.demo;
			const isOwn = user === "emile" || spaces?.some((space) => space.id === spaceId && space.by === user);
			if (!isOwn && (member !== user || named)) throw new DomainError("error.space.manage");
			const joined = members?.find((one) => one.space === spaceId && one.by === member)?.by;
			if (!joined) throw new DomainError("error.space.member");
			const others = admins?.[spaceId]?.filter((one) => one !== member) ?? [];
			await save({ ...session.demo, admins: { ...admins, [spaceId]: named ? [...others, joined] : others } });
		},

		async leaveOut(spaceId, itemId) {
			const graph = await load();
			if (!graph.spaces.some(space => space.id === spaceId && space.canManage)) throw new DomainError("error.space.manage");
			const { spaces } = requireItem(graph, itemId);
			if (!spaces.includes(spaceId)) throw new DomainError("error.item.unknown");
			await save({ ...session.demo, tagged: { ...session.demo.tagged, [itemId]: spaces.filter((id) => id !== spaceId) } });
		},

		backdrops: {
			async version(build) {
				return build === DRAWN_BUILD ? "demo" : null;
			},
			async get(build, version) {
				return build === DRAWN_BUILD && version === "demo" ? RELIEF : null;
			},
		},

		async join(spaceId, joined) {
			const { user } = requireUser(await load());
			const others = (session.demo.members ?? []).filter((member) => member.space !== spaceId || member.by !== user);
			await save({ ...session.demo, members: joined ? [...others, { space: spaceId, by: user, at: now() }] : others });
		},

		async usesOf(itemId) {
			const graph = await load();
			const written = new Set(graph.messages.map((message) => message.id));
			return (session.demo.uses ?? []).filter((use) => use.item === itemId).map((use) => ({
				by: use.by, at: new Date(use.at * 1000).toISOString(), domain: use.domain ? DEMO_DOMAIN : null,
				messageId: use.message && written.has(use.message) ? use.message : null,
			}));
		},

		async myDomain() {
			return session.demo.user ? DEMO_DOMAIN : null;
		},

		async declareUse(itemId, { lang, text, domain }) {
			const graph = await load();
			const { user } = requireUser(graph);
			if (!isUsable(requireItem(graph, itemId))) throw new DomainError("error.item.unknown");
			if (maintains(graph, itemId)) throw new DomainError("error.use.own");
			const state = session.demo;
			const isMine = (use: { item: string; by: string }) => use.item === itemId && use.by === user;
			const former = state.uses?.find(isMine);
			if (text && former?.message) throw new DomainError("error.use.reviewed");
			if (text && state.messages.length >= DEMO_LIMITS.messages) {
				throw new DomainError("error.demo.messages", { max: DEMO_LIMITS.messages });
			}
			const message = text ? `n${state.messages.length + 1}` : former?.message;
			await save({
				...state,
				...(text && { messages: [...state.messages, { item: itemId, lang, text, by: user, at: now() }] }),
				uses: [
					...(state.uses ?? []).filter((use) => !isMine(use)),
					{ item: itemId, ...(message && { message }), domain: domain === DEMO_DOMAIN, by: user, at: former?.at ?? now() },
				],
			});
		},

		async withdrawUse(itemId) {
			const { user } = requireUser(await load());
			const state = session.demo;
			const mine = state.uses?.find((use) => use.item === itemId && use.by === user);
			if (!mine) throw new DomainError("error.use.unknown");
			await save({
				...state, uses: state.uses?.filter((use) => use !== mine),
				...(mine.message && { undone: [...(state.undone ?? []), mine.message] }),
			});
		},

		async takenDrawings() {
			const graph = await load();
			const { user } = requireUser(graph);
			const taken = new Set<number>();
			for (const profile of graph.profiles.values()) {
				if (profile.id === user) continue;
				taken.add(profile.ownDrawing);
				if (profile.drawing !== null) taken.add(profile.drawing);
			}
			return taken;
		},

		async photoOf() {
			return null;
		},

		async maintainedItems() {
			const graph = await load();
			return cards(graph).filter((item) => maintains(graph, item.id));
		},

		async reportedMessages() {
			return new Set(session.demo.reports);
		},

		async publish({ item, maintain, forProject, need, forRequest, forBuild, sections = [] }) {
			const graph = await load();
			const { user, pageId } = requireUser(graph);
			let state = session.demo;
			if (state.additions >= DEMO_LIMITS.additions) {
				throw new DomainError("error.demo.additions", { max: DEMO_LIMITS.additions });
			}
			const tagged = withSpaces(graph, state, item.spaces);
			state = tagged.state;
			const stored = (created: NewItem, id: string) => ({
				id, type: created.type, missing: created.isMissing, lang: created.lang, title: created.title,
				summary: created.summary, spaces: tagged.ids, by: user, at: now(),
				...(created.body && { body: created.body }),
				...(created.already && { already: created.already }),
				...(created.todo && { todo: created.todo }),
				...(created.goal && { goal: created.goal }),
				...(created.offers?.length && { offers: created.offers }),
				...(created.url ? { url: created.url } : {}),
				...(created.license ? { license: created.license } : {}),
			});
			const id = `a${state.items.length + 1}`;
			state = {
				...state, additions: state.additions + 1, items: [...state.items, stored(item, id)],
				...(item.todo && { taskIds: { ...state.taskIds, [id]: (tasksOf(item.todo) ?? []).map(() => crypto.randomUUID()) } }),
				...(item.tags?.length && { tags: { ...state.tags, [id]: { ids: item.tags } } }),
			};
			if (item.type === "build" && !item.goal) throw new DomainError("error.goal");
			// A group build always has someone to look after it.
			if (maintain || item.type === "build") {
				state = addLinks(graph, state, [{ from: id, verb: "maintained_by", to: pageId }]);
			}
			if (forProject) {
				if (!manages(graph, forProject)) throw new DomainError("error.link.not_yours");
				state = addLinks(graph, state, [{ from: forProject, verb: "needs", to: id }]);
			}
			if (need) {
				if (requireItem(graph, need.existing).outcome) throw new DomainError("error.stage.closed");
				state = addLinks(graph, state, [{ from: id, verb: "needs", to: need.existing }]);
			}
			if (forRequest) {
				if (requireItem(graph, forRequest).outcome) throw new DomainError("error.stage.closed");
				state = addLinks(graph, state, [{ from: id, verb: "solves", to: forRequest }]);
			}
			if (forBuild) {
				if (!worksOn(graph, requireItem(graph, forBuild))) throw new DomainError("error.build.not_yours");
				state = addLinks(graph, state, [{ from: id, verb: "part_of", to: forBuild }]);
			}
			for (const section of sections) {
				const request = requireItem(graph, section);
				if (!request.isMissing || request.outcome) throw new DomainError("error.stage.closed");
				if (buildOf(graph, section)) throw new DomainError("error.build.taken");
				if (!mayEdit(card(graph, request), graph.links, { itemId: pageId })) throw new DomainError("error.link.not_yours");
			}
			state = addLinks(graph, state, sections.map((section) => ({ from: section, verb: "part_of", to: id })));
			const next = await save(state);
			return card(next, requireItem(next, id));
		},

		async editText(itemId, lang, fields) {
			const graph = await load();
			const { user, pageId } = requireUser(graph);
			const item = requireItem(graph, itemId);
			if (!mayEdit(card(graph, item), graph.links, { itemId: pageId })) throw new DomainError("error.edit.not_yours");
			const changed = changedFields(item, lang, withCurrent(item, lang, fields));
			const state = session.demo;
			checkEditCount(state);
			// The marks of the former list are now in its text.
			const { [itemId]: _written, ...ticks } = state.ticks ?? {};
			const next = await save({
				...state,
				...(changed.todo !== undefined && { taskIds: { ...state.taskIds, [itemId]: await editedIds(item, changed.todo, lang, state.taskIds?.[itemId]) } }),
				...(state.ticks && { ticks: changed.todo === undefined ? state.ticks : ticks }),
				edits: [...state.edits, { item: itemId, lang, fields: changed, by: user, at: now() }],
			});
			return card(next, requireItem(next, itemId));
		},

		async checkTask(itemId, { place, label, done }) {
			const graph = await load();
			const { pageId } = requireUser(graph);
			const item = requireItem(graph, itemId);
			if (!mayEdit(card(graph, item), graph.links, { itemId: pageId })) throw new DomainError("error.edit.not_yours");
			const isThere = allFields(item).some(({ todo }) => tasksOf(todo)?.[place - 1]?.label === label);
			if (!item.isMissing || !isThere) throw new DomainError("error.task.changed");
			const { ticks } = session.demo;
			await save({ ...session.demo, ticks: { ...ticks, [itemId]: { ...ticks?.[itemId], [place]: done } } });
		},

		async editAddress(itemId, { url, license, offers }) {
			const graph = await load();
			const { user } = requireUser(graph);
			const item = requireItem(graph, itemId);
			if (!manages(graph, itemId)) throw new DomainError("error.edit.not_yours");
			const sameOffers = !offers || offers.toSorted().join() === (item.offers ?? []).toSorted().join();
			if (sameOffers && item.url === url && item.license === license) throw new DomainError("error.edit.nothing");
			const state = session.demo;
			checkEditCount(state);
			await save({
				...state,
				addresses: [
					...state.addresses,
					{ item: itemId, offers, ...(url ? { url } : {}), ...(license ? { license } : {}), by: user, at: now() },
				],
			});
		},

		async saveProfile(lang, { name, summary, body, url, drawing }) {
			const graph = await load();
			const { user, pageId } = requireUser(graph);
			const item = requireItem(graph, pageId);
			const { fields } = localize(lang, item.text);
			let state: DemoState = session.demo;
			const words = { ...fields, title: name, summary, body };
			if (Object.entries(words).some(([key, value]) => fields[key as keyof typeof fields] !== value)) {
				checkEditCount(state);
				const changed = changedFields(item, lang, words);
				state = { ...state, edits: [...state.edits, { item: pageId, lang, fields: changed, by: user, at: now() }] };
			}
			if (item.url !== url) {
				checkEditCount(state);
				state = { ...state, addresses: [...state.addresses, { item: pageId, ...(url ? { url } : {}), by: user, at: now() }] };
			}
			const { [user]: _former, ...others } = state.drawings ?? {};
			state = { ...state, drawings: drawing === null ? others : { ...others, [user]: drawing } };
			const next = await save(state);
			return card(next, requireItem(next, pageId));
		},

		// The cookie of a visitor holds no file.
		async setPhoto() {},

		async deleteItem(itemId) {
			const graph = await load();
			const { user, pageId } = requireUser(graph);
			const item = requireItem(graph, itemId);
			if (!mayDelete(card(graph, item), graph.links, { id: user, itemId: pageId, superadmin: user === "emile" })) throw new DomainError("error.edit.not_yours");
			const build = item.isMissing ? buildOf(graph, itemId) : undefined;
			const isCountedOn = (build && !worksOn(graph, build)) || ((item.isMissing || item.type === "standard") &&
				graph.links.some((link) => link.to === itemId && link.verb !== "solves" && !maintains(graph, link.from)));
			if (isCountedOn && user !== "emile") throw new DomainError("error.delete.needed");
			await save({ ...session.demo, removed: [...(session.demo.removed ?? []), itemId] });
		},

		async setTags(itemId, ids) {
			const graph = await load();
			const { user } = requireUser(graph);
			const item = requireItem(graph, itemId);
			if (!isUsable(item) || !(manages(graph, itemId) || (item.createdBy === user && !hasMaintainer(graph, itemId)))) {
				throw new DomainError("error.edit.not_yours");
			}
			checkEditCount(session.demo);
			await save({ ...session.demo, tags: { ...session.demo.tags, [itemId]: { ids } } });
		},

		async setSpaces(itemId, names) {
			const graph = await load();
			const { user } = requireUser(graph);
			const item = requireItem(graph, itemId);
			const mayChoose = manages(graph, itemId) || (item.createdBy === user && !hasMaintainer(graph, itemId));
			if (!mayChoose) throw new DomainError("error.edit.not_yours");
			checkEditCount(session.demo);
			const { state, ids } = withSpaces(graph, session.demo, names);
			await save({ ...state, tagged: { ...state.tagged, [itemId]: ids } });
		},

		async addLink({ from, verb, to, origin }) {
			const graph = await load();
			const { user, pageId } = requireUser(graph);
			const state = session.demo;
			if ((verb === "needs" || verb === "solves" || verb === "part_of") && requireItem(graph, to).outcome) throw new DomainError("error.stage.closed");
			checkLink(requireItem(graph, from), verb, requireItem(graph, to), {
				exists: graph.links.some(
					(link) => link.from === from && link.verb === verb && link.to === to,
				),
				maintainsFrom: manages(graph, from),
				mayEditFrom: mayEdit(card(graph, requireItem(graph, from)), graph.links, { itemId: pageId }),
			});
			if (verb === "maintained_by") {
				if (hasMaintainer(graph, from)) throw new DomainError("error.link.has_maintainer");
				if (user !== "emile" || to !== pageId || requireItem(graph, from).type === "standard") throw new DomainError("error.link.only_yourself");
			}
			if (verb === "part_of" && requireItem(graph, to).type === "build") {
				if (buildOf(graph, from)) throw new DomainError("error.build.taken");
				if (!worksOn(graph, requireItem(graph, to))) throw new DomainError("error.build.not_yours");
			}
			checkLinkCount(state);
			await save({ ...state, links: [...state.links, { from, verb, to, origin, by: user, at: now() }] });
		},

		async removeLink(linkId, verb) {
			const graph = await load();
			const { user } = requireUser(graph);
			const link = graph.links.find((one) => one.id === linkId && one.verb === verb && one.verb !== "maintained_by");
			const to = link && graph.items.get(link.to);
			const arranges = !!to && (link.verb === "solves" ? leads(graph, to) || worksOn(graph, buildOf(graph, to.id))
				: link.verb === "part_of" && to.type === "build" && (worksOn(graph, to) || leads(graph, requireItem(graph, link.from))));
			if (!link || (link.by !== user && !manages(graph, link.from) && !arranges)) throw new DomainError("error.link.gone");
			await save({ ...session.demo, undone: [...(session.demo.undone ?? []), linkId] });
		},

		async confirmUse(projectId, itemId) {
			const graph = await load();
			const { user } = requireUser(graph);
			if (!manages(graph, projectId)) throw new DomainError("error.link.not_yours");
			if (requireItem(graph, itemId).isMissing) throw new DomainError("error.confirm.missing");
			const needed = graph.links.some(
				(link) => link.verb === "needs" && link.from === projectId && link.to === itemId,
			);
			if (!needed) throw new DomainError("error.confirm.unknown");
			const state = session.demo;
			await save({
				...state,
				confirmed: [...state.confirmed, { from: projectId, to: itemId, by: user, at: now() }],
			});
		},

		async markBuilt(itemId, { url, type, license }) {
			const graph = await load();
			const { user, pageId } = requireUser(graph);
			if (!requireItem(graph, itemId).isMissing) throw new DomainError("error.built.already");
			if (requireItem(graph, itemId).outcome) throw new DomainError("error.stage.closed");
			const owned = hasMaintainer(graph, itemId);
			if (!manages(graph, itemId)) throw new DomainError("error.built.not_yours");
			let state = session.demo;
			state = {
				...state,
				built: [
					...state.built,
					{ item: itemId, url, type, ...(license ? { license } : {}), by: user, at: now() },
				],
			};
			// Whoever brings the piece looks after it, unless someone already does.
			if (!owned) {
				checkLinkCount(state);
				state = addLinks(graph, state, [{ from: itemId, verb: "maintained_by", to: pageId }]);
			}
			await save(state);
		},

		async moveStage(itemId, { to, outcome, url }) {
			const graph = await load();
			const { user } = requireUser(graph);
			const item = requireItem(graph, itemId);
			// The team of a group build says when a section is done, and opens it again.
			const arranges = item.isMissing && worksOn(graph, buildOf(graph, itemId)) && (to === "open" || outcome === "solved");
			if (!leads(graph, item) && !arranges) throw new DomainError("error.stage.not_yours");
			const here = stageOf(item);
			if (to === "open" ? here !== "closed" : here === null || here === "closed") {
				throw new DomainError("error.stage.changed");
			}
			await save({ ...session.demo, stages: [...(session.demo.stages ?? []), {
				item: itemId, to, ...(outcome && { outcome }), ...(url && { url }), by: user, at: now(),
			}] });
		},

		async claim(itemId) {
			const graph = await load();
			const { pageId } = requireUser(graph);
			requireItem(graph, itemId);
			if (session.demo.user !== "emile" || hasMaintainer(graph, itemId)) throw new DomainError("error.link.has_maintainer");
			checkLinkCount(session.demo);
			await save(
				addLinks(graph, session.demo, [{ from: itemId, verb: "maintained_by", to: pageId }]),
			);
		},

		async addMessage(itemId, { lang, text, parentId, taskId }) {
			const graph = await load();
			const { user } = requireUser(graph);
			const request = requireItem(graph, itemId);
			if (isPeople(request.type)) throw new DomainError("error.message.unknown");
			const state = session.demo;
			if (taskId && !(await demoIds(request, state.taskIds?.[itemId])).includes(taskId)) throw new DomainError("error.task.changed");
			if (parentId && (!graph.messages.some(m => m.id === parentId && m.taskId === taskId && m.itemId === itemId && !m.parentId)
				|| state.uses?.some(use => use.message === parentId))) throw new DomainError("error.message.unknown");
			if (state.messages.length >= DEMO_LIMITS.messages) {
				throw new DomainError("error.demo.messages", { max: DEMO_LIMITS.messages });
			}
			await save({
				...state, messages: [...state.messages, { item: itemId, parentId, taskId, lang, text, by: user, at: now() }],
			});
			return `n${state.messages.length + 1}`;
		},

		async editMessage(messageId, text, lang) {
			const graph = await load();
			const { user } = requireUser(graph);
			if (!graph.messages.some((message) => message.id === messageId && message.by === user)) {
				throw new DomainError("error.message.unknown");
			}
			const state = session.demo;
			await save({ ...state, reworded: { ...state.reworded, [messageId]: { text, lang } } });
		},

		async unreadBySender() {
			const counts: Record<string, number> = {};
			for (const message of session.demo.direct ?? []) {
				if (message.recipient === session.demo.user && !message.read) counts[message.by] = (counts[message.by] ?? 0) + 1;
			}
			return counts;
		},

		async markMessagesRead(ids) {
			const { user } = requireUser(await load());
			const direct = session.demo.direct ?? [];
			const unread = (m: typeof direct[number]) => m.recipient === user && !m.read && ids.includes(m.id);
			if (!direct.some(unread)) return false;
			await save({ ...session.demo, direct: direct.map((m) => unread(m) ? { ...m, read: true } : m) });
			return true;
		},

		async conversations() {
			const { user } = requireUser(await load());
			const times = new Map<string, string>();
			for (const { by, recipient, at } of session.demo.direct ?? []) {
				if (user === by || user === recipient) times.set(user === by ? recipient : by, new Date(at * 1000).toISOString());
			}
			return [...times].map(([partner, at]) => ({ partner, at })).toSorted((a, b) => b.at.localeCompare(a.at));
		},

		async privateMessages(partner, offset, limit) {
			const { user } = requireUser(await load());
			const messages = (session.demo.direct ?? []).filter(({ by, recipient }) =>
				(by === user && recipient === partner) || (by === partner && recipient === user));
			return Promise.all(messages.toReversed().slice(offset, offset + limit).map(async ({ at, text, lang, ...rest }) => ({
				...rest, at: new Date(at * 1000).toISOString(),
				text: { lang, original: { text }, translations: await translateFields(translator, lang, { text }, LANGS) },
			})));
		},

		async sendPrivate(partner, lang, text) {
			const graph = await load();
			const { user } = requireUser(graph);
			if (user === partner || !graph.profiles.get(partner)?.itemId) throw new DomainError("error.message.unknown");
			const direct = session.demo.direct ?? [];
			if (direct.length >= DEMO_LIMITS.messages) throw new DomainError("error.demo.messages", { max: DEMO_LIMITS.messages });
			await save({ ...session.demo, direct: [...direct, {
				by: user, recipient: partner, at: now(), id: crypto.randomUUID(), text, lang, edited: false,
			}] });
		},

		async editPrivate(partner, id, text, lang) {
			await changePrivate(partner, id, text, lang);
		},

		async deletePrivate(partner, id) {
			await changePrivate(partner, id);
		},

		async deleteMessage(messageId) {
			const graph = await load();
			const { user } = requireUser(graph);
			if (!graph.messages.some((message) => message.id === messageId && (message.by === user || user === "emile"))) {
				throw new DomainError("error.message.unknown");
			}
			const state = session.demo;
			await save({ ...state, undone: [...(state.undone ?? []), messageId] });
		},

		async report(messageId) {
			const graph = await load();
			requireUser(graph);
			if (!graph.messages.some((message) => message.id === messageId)) {
				throw new DomainError("error.message.unknown");
			}
			const state = session.demo;
			if (state.reports.includes(messageId) || state.reports.length >= DEMO_LIMITS.reports) return;
			await save({ ...state, reports: [...state.reports, messageId] });
		},
	};
}
