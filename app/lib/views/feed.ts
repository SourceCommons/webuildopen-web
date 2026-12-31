import { markdownText } from "~/lib/views/markdown";
import type { ItemCard, Lang } from "../domain/types";
import { type MessageKey, t } from "../i18n/messages";
import { itemPath } from "../i18n/paths";
import { localize } from "./present";

// XML has no way to write most control characters, even escaped.
// oxlint-disable-next-line no-control-regex
const escape = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
	.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

/** What was added lately, for the readers that follow an address (RFC 4287). */
export function atomFeed(
	lang: Lang, { title, self, page, origin, shared }: { title: string; self: string; page: string; origin: string; shared: boolean }, items: ItemCard[],
): Response {
	const entries = items.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
	const body = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		`<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${lang}">`,
		`<title>${escape(title)}</title><id>${escape(origin + self)}</id>`,
		`<link rel="self" type="application/atom+xml" href="${escape(origin + self)}"/><link href="${escape(origin + page)}"/>`,
		`<updated>${entries[0]?.createdAt ?? "2026-12-28T00:00:00.000Z"}</updated><author><name>${t(lang, "site.name")}</name></author>`,
		...entries.map((item) => {
			const { fields } = localize(lang, item.text);
			const kind = t(lang, item.isMissing ? "tag.missing" : `tag.${item.type}` as MessageKey);
			return `<entry><title>${escape(`${fields.title} (${kind})`)}</title><id>tag:${new URL(origin).hostname},2026:${escape(item.id)}</id>`
				+ `<link href="${escape(origin + itemPath(lang, item.slugs[lang]))}"/><updated>${item.createdAt}</updated>`
				+ `<summary>${escape(markdownText(fields.summary))}</summary></entry>`;
		}),
		"</feed>",
	].join("\n");
	return new Response(body, { headers: {
		"Content-Type": "application/atom+xml; charset=utf-8", "X-Robots-Tag": "noindex",
		...(shared && { "Cache-Control": "public, max-age=900" }),
	} });
}
