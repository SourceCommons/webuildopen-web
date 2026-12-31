import { RESERVED_SLUGS } from "../i18n/paths";
import { DomainError } from "./errors";
import { slugify } from "./text";

/** A free address for a title: adds "-2", "-3"… when it is taken or reserved. */
export function freeSlug(title: string, isTaken: (slug: string) => boolean): string {
	const base = slugify(title);
	if (!base) throw new DomainError("error.title.unreadable");
	if (!RESERVED_SLUGS.has(base) && !isTaken(base)) return base;
	for (let suffix = 2; ; suffix++) {
		const slug = `${base}-${suffix}`;
		if (!isTaken(slug)) return slug;
	}
}
