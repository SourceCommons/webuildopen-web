import { DomainError } from "./errors";
import { freeSlug } from "./slugs";
import { isPeople, type Item, type ItemCard, type ItemFields, type Lang, type Link, type Profile } from "./types";

/**
 * Who may rewrite a page: the people who look after it. A page about a person is
 * theirs, and a page nobody looks after is open to everyone. Someone without an
 * account is told what they could do once signed in. The whole team of a group
 * build, contributors included, writes its sections.
 */
export function mayEdit(item: Pick<ItemCard, "managed" | "canManage" | "canArrange" | "buildId" | "id" | "type">, links: Link[], user: Pick<Profile, "itemId"> | null): boolean {
	if (isPeople(item.type)) return user?.itemId === item.id;
	if (item.buildId) return !!user && !!(item.canManage || item.canArrange);
	if (item.managed) return !!user && !!item.canManage;
	const maintainers = links.filter((link) => link.verb === "maintained_by" && link.from === item.id);
	return maintainers.length === 0 || maintainers.some((link) => link.to === user?.itemId);
}

/** Who may delete a page: who looks after it, or who added it while nobody does. */
export function mayDelete(
	item: Pick<Item, "managed" | "canManage" | "id" | "type" | "createdBy">, links: Link[], user: Pick<Profile, "id" | "itemId" | "superadmin"> | null,
): boolean {
	if (!user || item.type === "person") return false;
	if (user.superadmin) return true;
	if (item.managed) return !!user && !!item.canManage;
	const maintainers = links.filter((link) => link.verb === "maintained_by" && link.from === item.id);
	return maintainers.length === 0 ? item.createdBy === user.id : maintainers.some((link) => link.to === user.itemId);
}

/**
 * What an edit really changes in one language. Copying the original into
 * another language is not a translation, and is refused like an empty edit.
 */
export function changedFields(item: Item, lang: Lang, fields: ItemFields): Partial<ItemFields> {
	const { original, translations } = item.text;
	const current = item.text.lang === lang ? original : translations[lang]?.fields;
	const names = Object.keys(fields) as (keyof ItemFields)[];
	const differsFrom = (other: ItemFields) => names.filter((name) => (fields[name] ?? "") !== (other[name] ?? ""));

	const changed = current ? differsFrom(current) : names.filter((name) => fields[name] !== "");
	const isCopy = item.text.lang !== lang && !current && differsFrom(original).length === 0;
	if (changed.length === 0 || isCopy) throw new DomainError("error.edit.nothing");
	// Refuses a title that cannot become an address before anything is kept.
	freeSlug(fields.title, () => false);
	return Object.fromEntries(changed.map((name) => [name, fields[name]]));
}

/** What someone changed, on top of what the page says now in that language. */
export function withCurrent(item: Item, lang: Lang, fields: Partial<ItemFields>): ItemFields {
	return { ...(item.text.translations[lang]?.fields ?? item.text.original), ...fields };
}

/** A short mark of a text, to know later whether someone changed what they were shown. */
export function mark(text: string): string {
	let hash = 0x811c9dc5;
	for (const char of text.replaceAll("\r\n", "\n").trim()) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0;
	return hash.toString(36);
}

/** The marks of everything a form shows, kept in the form itself. */
export const marks = (shown: Record<string, string>): string =>
	Object.entries(shown).map(([name, text]) => `${name}:${mark(text)}`).join(" ");
