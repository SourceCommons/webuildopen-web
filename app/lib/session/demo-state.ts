import { AUDIENCES } from "../domain/ratings";
import {responseRow} from "../domain/surveys";
import { settings, opinion, expertise } from "../domain/experts";
import { draftContent, hold } from "../http/agent-drafts";
import { z } from "zod";
import { DEMO_ACCOUNTS } from "~/content/demo/data";
import { ROLES, NETWORKS } from "../domain/team";
import { DRAWINGS } from "../domain/drawings";
import { MOVES, OUTCOMES } from "../domain/stages";
import { ITEM_TYPES, REACTIONS, LINK_ORIGINS, RESOURCE_TYPES, VERBS, WRITING_LANGS } from "../domain/types";

/** Who did it and when, in seconds. */
const signed = { by: z.enum(DEMO_ACCOUNTS), at: z.number().int() };
const lang = z.enum(WRITING_LANGS);

/**
 * Everything a visitor adds to the demo. It lives in their signed cookie: the
 * server keeps nothing, since two requests may not reach the same machine.
 */
export const demoStateSchema = z.object({
	prompts: z.array(z.object({
		id: z.string(), audience: z.enum(AUDIENCES), lang, title: z.string(), body: z.string(), tags: z.array(z.string()), edited: z.boolean().optional(), ...signed,
	})).optional(),
	/** The notes given here, by the address of a prompt or of a project. */
	ratings: z.array(z.object({ id: z.string(), on: z.string(), stars: z.number().int().nullable(), body: z.string(), lang, edited: z.boolean().optional(), ...signed })).optional(),
	/** Projects that ask for reviews. */
	reviewCalls: z.array(z.string()).optional(),
	pro: z.partialRecord(z.enum(DEMO_ACCOUNTS), z.object({ expertise: z.string(), projects: z.array(z.string()), at: z.number().int() })).optional(),
	expertFields: z.record(z.string(),z.array(expertise)).optional(),
	expertNotices: z.array(z.object({ build:z.string(), entry:z.uuid(), ...signed })).optional(),
	surveys:z.record(z.string(),z.object({config:settings,responses:z.array(responseRow.extend({by:z.string()}))})).optional(),
	experts: z.record(z.string(), z.object({ settings, opinions: z.array(opinion) })).optional(),
	draftRefusal: z.object({ id: z.uuid(), title: z.string(), rejected_at: z.string(), reason: z.string() }).optional(),
	agentDraft: z.object({ hold:hold.optional(), revision: z.uuid(), content: draftContent }).nullable().optional(),
	user: z.enum(DEMO_ACCOUNTS).optional(),
	teams: z.record(z.string(), z.array(z.object({
		id: z.string(), role: z.enum(ROLES), visible: z.boolean(), profile: z.string().nullable(),
		network: z.enum(NETWORKS).nullable(), identifier: z.string().nullable(),
		prior: z.object({ role: z.enum(["contributor", "maintainer"]), visible: z.boolean() }).optional(),
		previous: z.object({ id: z.string(), visible: z.boolean() }).optional(),
	}))).optional(),
	/** Number of times the add page was used, whatever it created. */
	additions: z.number().int(),
	items: z.array(
		z.object({
			id: z.string(), type: z.enum(ITEM_TYPES), missing: z.boolean(), lang,
			body: z.string().optional(), already: z.string().optional(), todo: z.string().optional(),
			goal: z.string().optional(), offers: z.array(z.enum(RESOURCE_TYPES)).optional(),
			title: z.string(), summary: z.string(), url: z.string().optional(),
			license: z.string().optional(), spaces: z.array(z.string()), ...signed,
		}),
	),
	links: z.array(
		z.object({
			from: z.string(), verb: z.enum(VERBS), to: z.string(), origin: z.enum(LINK_ORIGINS), ...signed,
		}),
	),
	/** Projects that turned "needs" into "uses" once the piece was built. */
	confirmed: z.array(z.object({ from: z.string(), to: z.string(), ...signed })),
	built: z.array(
		z.object({
			item: z.string(), url: z.string(), type: z.enum(["project", ...RESOURCE_TYPES]),
			license: z.string().optional(), ...signed,
		}),
	),
	/** Pages closed or opened again, in order. */
	stages: z.array(z.object({
		item: z.string(), to: z.enum(MOVES), outcome: z.enum(OUTCOMES).optional(), url: z.string().optional(), ...signed,
	})).optional(),
	/** Tasks ticked or not any more, by page and by place. */
	taskIds: z.record(z.string(), z.array(z.uuid())).optional(),
	ticks: z.record(z.string(), z.record(z.string(), z.boolean())).optional(),
	edits: z.array(
		z.object({
			item: z.string(), lang,
			fields: z.object({
				title: z.string(), summary: z.string(), body: z.string(),
				already: z.string(), todo: z.string(), goal: z.string(),
			}).partial(),
			...signed,
		}),
	),
	/** New type, external address and licence. Left out means "none". */
	addresses: z.array(
		z.object({ item: z.string(), offers: z.array(z.enum(RESOURCE_TYPES)).optional(), url: z.string().optional(), license: z.string().optional(), ...signed }),
	),
	messages: z.array(z.object({ item: z.string(), parentId: z.string().optional(), taskId: z.uuid().optional(), lang, text: z.string(), ...signed })),
	reworded: z.record(z.string(), z.union([z.string(), z.object({ text: z.string(), lang: lang.optional() })])).optional(),
	direct: z.array(z.object({
		id: z.string(), recipient: z.string(), lang, text: z.string(), edited: z.boolean(), read: z.boolean().optional(), ...signed,
	})).optional(),
	visits: z.record(z.string(), z.number()).optional(),
	viewedAt: z.record(z.string(), z.number()).optional(),
	messageVotes: z.record(z.string(), z.array(z.enum(DEMO_ACCOUNTS))).optional(),
	reactions: z.record(z.string(), z.partialRecord(z.enum(DEMO_ACCOUNTS), z.enum(REACTIONS))).optional(),
	reports: z.array(z.string()),
	members: z.array(z.object({ space: z.string(), ...signed })).optional(),
	/** Items an account uses. The review is one of the messages above. */
	uses: z.array(z.object({ item: z.string(), message: z.string().optional(), domain: z.boolean(), ...signed })).optional(),
	/** Spaces that did not exist, and the pages whose spaces changed. */
	spaces: z.array(z.object({ id: z.string(), name: z.string(), by: signed.by.optional() })).optional(),
	removedSpaces: z.array(z.string()).optional(),
	/** The sentence of each space in both languages, and the members who help to run it. */
	described: z.record(z.string(), z.object({ fr: z.string(), en: z.string() })).optional(),
	admins: z.record(z.string(), z.array(z.enum(DEMO_ACCOUNTS))).optional(),
	tags: z.record(z.string(), z.object({ ids: z.array(z.string()) })).optional(),
	tagged: z.record(z.string(), z.array(z.string())).optional(),
	/** Pages deleted by this visitor. */
	removed: z.array(z.string()).optional(),
	/** Links and messages taken back by this visitor. */
	undone: z.array(z.string()).optional(),
	/** When each account last read its news. */
	newsSeen: z.partialRecord(z.enum(DEMO_ACCOUNTS), z.number().int()).optional(),
	/** The drawing each account picked. */
	drawings: z.partialRecord(z.enum(DEMO_ACCOUNTS), z.number().int().nonnegative().transform((n) => n % DRAWINGS)).optional(),
});

export type DemoState = z.infer<typeof demoStateSchema>;
export type DemoAccount = (typeof DEMO_ACCOUNTS)[number];

export function emptyDemoState(): DemoState {
	return {
		additions: 0, items: [], links: [], confirmed: [], built: [], edits: [], addresses: [],
		messages: [], reports: [],
	};
}

export function isEmptyDemoState(state: DemoState): boolean {
	return (
		!state.prompts && !state.ratings && !state.reviewCalls && !state.pro && !state.surveys && !state.experts && !state.expertFields && !state.user && state.agentDraft === undefined && !state.teams && !state.reactions && !state.messageVotes && !state.direct?.length && !state.reworded && state.additions === 0 && state.links.length === 0 && state.edits.length === 0 &&
		state.addresses.length === 0 &&
		state.confirmed.length === 0 && state.built.length === 0 && state.messages.length === 0 &&
		state.reports.length === 0 && !state.drawings && !state.stages?.length && !state.ticks && !state.described && !state.admins && !state.tags && !state.tagged && !state.removedSpaces && !state.removed && !state.undone && !state.members?.length && !state.uses?.length
	);
}
