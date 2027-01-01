import type { ItemCard, ItemFields, Lang, Revision, RevisionKind, WritingLang } from "../domain/types";
import { type MessageKey, t } from "../i18n/messages";
import { itemPath } from "../i18n/paths";
import type { Repository } from "../repository/types";
import { type ItemRef, itemRef } from "./present";

export interface RevisionView {
	reason?: Revision["reason"];
	id: string;
	at: string;
	kind: RevisionKind;
	author: { verified?: boolean; name: string; href: string | null };
	item: ItemRef;
	other: ItemRef | null;
	verb: MessageKey | null;
	lang: WritingLang | null;
	move?: Revision["move"];
	outcome?: Revision["outcome"];
	changes: { field: keyof ItemFields; before: string; after: string }[];
	url: string | null;
}

const FIELDS: (keyof ItemFields)[] = ["title", "summary", "body", "already", "todo", "goal"];

/** Turns revisions into what the history and the recent changes show. */
export async function revisionViews(
	repository: Repository, lang: Lang, revisions: Revision[],
): Promise<RevisionView[]> {
	const profiles = await repository.profiles([...new Set(revisions.map((revision) => revision.by))]);
	const ids = new Set(revisions.flatMap((one) => (one.otherId ? [one.itemId, one.otherId] : [one.itemId])));
	for (const profile of profiles.values()) if (profile.itemId) ids.add(profile.itemId);
	const items: Map<string, ItemCard> = await repository.getItems([...ids]);

	return revisions.flatMap((revision) => {
		const item = items.get(revision.itemId);
		const other = revision.otherId ? items.get(revision.otherId) : undefined;
		if (!item || (revision.otherId && !other)) return [];
		const profile = profiles.get(revision.by);
		const page = profile?.itemId ? items.get(profile.itemId) : undefined;
		const ref = itemRef(lang, item);
		if (revision.messageId) ref.href += "#message-" + revision.messageId;
		return {
			reason: revision.reason,
			id: revision.id, at: revision.at, kind: revision.kind,
			author: { verified: !!page?.verified, name: profile?.name ?? t(lang, "author.gone"), href: page ? itemPath(lang, page.slugs[lang]) : null },
			item: ref, other: other ? itemRef(lang, other) : null,
			verb: revision.verb ? (`verb.${revision.verb}.out` as const) : null,
			lang: revision.lang ?? null, move: revision.move, outcome: revision.outcome,
			changes: FIELDS.flatMap((field) => {
				const before = revision.before?.[field] ?? "";
				const after = revision.after?.[field] ?? "";
				return before === after ? [] : [{ field, before, after }];
			}),
			url: revision.url ?? null,
		};
	});
}
