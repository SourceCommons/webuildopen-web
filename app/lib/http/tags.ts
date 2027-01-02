import { z } from "zod";
import { MAX_TAGS, shownTags, topicId, keyword, keywordId, TOPICS } from "../domain/tags";

const isTopic = (id: string) => !!keyword(id) || TOPICS.some(topic => topic.id === id);

export const tagIds = z.array(z.string().refine(isTopic, { error: issue => String(issue.input).startsWith("k:") ? "error.tags.keyword" : "error.tags.unknown" }))
	.max(MAX_TAGS, "error.tags.many")
	.refine(ids => new Set(ids).size === ids.length, "error.tags.unknown");

/** Agents may still send a narrower subject: it becomes the topic that covers it. */
export const sentTags = z.array(z.string().regex(/^Q[1-9]\d{0,11}$/)).max(5).transform(ids => shownTags(ids));

/** A form opened before the list changed may still send a narrower subject. */
export const tagField = (allowed: boolean) => z.string()
	.transform(text => text ? text.split(",").map(id => topicId(id.trim())) : [])
	.transform(ids => [...new Set(ids)])
	.pipe(tagIds.refine(ids => allowed || !ids.length, "error.tags.unknown"));

/** One box for each topic. Drafts store one string. */
export function joinTags(form: FormData) {
	const value = String(form.get("keyword") ?? "").trim();
	if (value) form.append("tags", value.includes(",") ? "k:" : keywordId(value));
	form.delete("keyword");
	if (form.has("tags") || form.has("asksTags")) form.set("tags", form.getAll("tags").join(","));
}
