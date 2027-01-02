import { z } from "zod";
import { MAX_TAGS } from "../domain/tags";

export const qid = /^Q[1-9]\d{0,11}$/;
export const tagIds = z.array(z.string().regex(qid, "error.tags.unknown"))
	.max(MAX_TAGS, "error.tags.many")
	.refine(ids => new Set(ids).size === ids.length, "error.tags.duplicate");
export const tagDetails = z.array(z.object({
	id: z.string().regex(qid), name: z.string().min(1).max(120), fr: z.string().max(120),
	aliases: z.array(z.string().max(80)).max(6).optional(),
})).max(MAX_TAGS);

export const tagField = (allowed: boolean) => z.string()
	.transform(text => text ? text.split(",").map(id => id.trim()) : [])
	.pipe(tagIds.refine(ids => allowed || !ids.length, "error.tags.unknown"));

/** The native list sends one value per selection. Drafts store one string. */
export function joinTags(form: FormData) {
	if (form.has("tags") || form.has("tagPicker")) form.set("tags", form.getAll("tags").join(","));
}
