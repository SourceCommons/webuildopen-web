import { RESERVED_SLUGS } from "../i18n/paths";
import { DomainError } from "./errors";
import { slugify } from "./text";
import type { Space } from "./types";

export const SPACES_PER_ITEM = 5;
const LONGEST_NAME = 40;

/** Words that the site may need one day at webuildopen.com/word, languages included. */
export const RESERVED_SPACES: ReadonlySet<string> = new Set([
	...RESERVED_SLUGS,
	"feed", "login", "logout", "sign-up", "inscription", "contact", "security", "securite", "privacy",
	"confidentialite", "legal", "mentions-legales", "terms", "conditions", "help", "aide", "support",
	"docs", "documentation", "blog", "account", "compte", "settings", "parametres", "profile",
	"profil", "status", "pricing", "tarifs", "team", "equipe", "moderation", "report", "static",
	"public", "well-known", "www", "mail", "webuildopen", "we-build-open", "ar", "de", "es", "it",
	"ja", "nl", "pl", "pt", "ro", "tr", "uk", "vi", "zh",
]);

/** Reads "maps, #genealogy": names between commas, each of them once. */
export function parseSpaces(text: string): string[] {
	const names = new Map<string, string>();
	for (const part of text.split(/[,;\n]/)) {
		const name = part.replace(/\s+/g, " ").trim().replace(/^#+\s*/, "");
		if (!name) continue;
		const slug = slugify(name);
		if (Math.max(name.length, slug.length) > LONGEST_NAME) {
			throw new DomainError("error.spaces.name_long", { name, max: LONGEST_NAME });
		}
		if (!slug || RESERVED_SPACES.has(slug)) throw new DomainError("error.spaces.name_taken", { name });
		if (!names.has(slug)) names.set(slug, name);
	}
	if (names.size > SPACES_PER_ITEM) throw new DomainError("error.spaces.many", { max: SPACES_PER_ITEM });
	return [...names.values()];
}

/** A first request or group build makes a community. Until then, the name is a topic: a label on the pages that carry it. */
export function isCommunity({ efforts }: Pick<Space, "efforts">): boolean {
	return efforts > 0;
}

/** Whether this is a name the space goes by, and not only a translation of it. */
export function isNameOf(space: Space, name: string): boolean {
	return [space.id, ...Object.values(space.slugs), ...Object.values(space.names).map(slugify)].includes(slugify(name));
}

/** The space someone means: by its address, or by its name in any language. */
export function findSpace(spaces: Space[], name: string): Space | undefined {
	const slug = slugify(name);
	const means = (space: Space) => [space.id, ...Object.values(space.slugs), ...[...Object.values(space.names), ...(space.aliases ?? [])].map(slugify)].includes(slug);
	return spaces.find((space) => space.id === slug) ?? spaces.find(means);
}
