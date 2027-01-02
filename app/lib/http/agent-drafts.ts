import { sentTags, tagField } from "./tags";
import { z } from "zod";
import { LIMITS, type TextLimits } from "../domain/limits";
import { validHandle } from "../domain/team";
import { slugify, toSentence } from "../domain/text";
import { RESOURCE_TYPES, WRITING_LANGS } from "../domain/types";
import { parseHttpsUrl } from "../domain/urls";
import { address, languageChoice, line, paragraphs, parseForm, resourceType, spaceNames, textLanguage, type FormErrors } from "./forms";

const ownerFields = {
	ownerNetwork: z.enum(["github", "x"], { error: "error.team.owner_handle" }),
	ownerHandle: z.string(),
};

// Check stored values too. A sender with a key can call the database directly.
export const draftContent = z.strictObject({
	...ownerFields,
	type: z.enum(["project", ...RESOURCE_TYPES]),
	isMissing: z.boolean(),
	lang: z.enum(WRITING_LANGS),
	title: z.string().min(1).max(LIMITS.title),
	summary: z.string().min(1).max(LIMITS.summary),
	body: z.string().max(LIMITS.body),
	already: z.string().max(LIMITS.listField),
	todo: z.string().max(LIMITS.listField),
	tagDetails: z.unknown().optional(), tags: sentTags.optional(),
	spaces: z.array(z.string().max(40)).max(5),
	url: z.string().refine(url => parseHttpsUrl(url) === url).nullable(),
	license: z.string().max(LIMITS.license).nullable(),
}).refine(item => validHandle(item.ownerNetwork, item.ownerHandle)).refine(item => item.isMissing ? !item.tags?.length && item.type !== "project" && !item.url && !item.license
	: item.type === "project" || (!!item.url && !item.todo));

export type DraftContent = z.infer<typeof draftContent>;
export const hold = z.object({
	id: z.uuid(), network: z.enum(["github","x","email"]), identifier: z.string(), request:z.string().nullable(),
});
export type Hold = z.infer<typeof hold>;
export const preview = z.object({
	id:z.uuid(), request:z.string().nullable(), network:hold.shape.network, title:z.string(), summary:z.string(),
	body:z.string().nullish(), lang:z.enum(WRITING_LANGS), url:z.string().nullable(), eligible:z.boolean(),
});
export type Preview = z.infer<typeof preview>;
export interface AgentDraft {
	hold?: Hold | null;
	id: string;
	revision: string;
	content: DraftContent | null;
	review_note?: string | null;
	image_source?: string | null;
}

export function draftKind(item: DraftContent) {
	return item.isMissing ? "request" : item.type === "project" ? "project" : "resource";
}

export const agentInput = z.strictObject({
	...ownerFields,
	kind: z.enum(["request", "resource", "project"]),
	image: z.strictObject({
		source: z.string().refine(url => !!parseHttpsUrl(url)),
		webp: z.base64().min(28).max(400000).refine(value => {
			if (value.length > 400000) return false;
			try {
				const bytes = atob(value);
				return bytes.length < 300000 && bytes.startsWith("RIFF") && bytes.slice(8, 12) === "WEBP"
					&& ["VP8 ", "VP8X", "VP8L"].includes(bytes.slice(12, 16));
			} catch { return false; }
		}),
	}).optional(),
	title: z.string(), summary: z.string(), lang: z.enum(WRITING_LANGS),
	type: resourceType.optional(), url: z.string().optional(), license: z.string().optional(),
	body: z.string().optional(), already: z.string().optional(), todo: z.string().optional(),
	tags: sentTags.optional(),
	spaces: z.array(z.string()).max(5).optional(),
}).refine(input => input.kind === "project" ? !input.type : !!input.type)
	.refine(input => input.kind !== "request" || (!input.url && !input.license && !input.image))
	.refine(input => input.kind !== "resource" || !input.todo);

export function readDraft(form: FormData, kind: ReturnType<typeof draftKind>, limits: TextLimits):
	{ value: DraftContent; errors: null } | { value: null; errors: FormErrors } {
	const result = parseForm(z.object({
		...ownerFields,
		title: line(limits.title, "error.title.required").refine(value => slugify(value), "error.title.unreadable"),
		summary: paragraphs(limits.summary, "error.summary.required"),
		body: paragraphs(limits.body), already: paragraphs(limits.listField), todo: paragraphs(limits.listField),
		lang: languageChoice, spaces: spaceNames, tags: tagField(kind !== "request"),
		type: kind === "project" ? z.string().transform(() => "project" as const) : resourceType,
		url: address(limits, kind === "resource" ? "error.url" : undefined), license: line(limits.license),
	}), form);
	if (result.errors) return result;
	const fields = result.value;
	fields.ownerHandle = fields.ownerHandle.trim().toLowerCase().replace(/^@/, "");
	if (!validHandle(fields.ownerNetwork, fields.ownerHandle))
		return { value: null, errors: { ownerHandle: { key: "error.team.owner_handle" } } };
	return { errors: null, value: {
		...fields, isMissing: kind === "request",
		lang: textLanguage(fields.lang, fields.summary) ?? textLanguage(fields.lang, fields.title) ?? "en",
		summary: toSentence(fields.summary, limits.summary),
		license: kind === "request" ? null : fields.license || null,
		url: kind === "request" ? null : fields.url,
		todo: kind === "resource" ? "" : fields.todo,
	} };
}
