import { slugify } from "../domain/text";
import { type ItemCard, type ItemType, type Lang, RESOURCE_TYPES } from "../domain/types";
import type { FormErrors } from "../http/forms";
import type { Repository } from "../repository/types";
import { type ItemRef, itemRef, type ListEntry, listEntry } from "./present";

/** What a person may add. */
export const ADD_KINDS = ["missing", "build", "project", "standard"] as const;
export type AddKind = (typeof ADD_KINDS)[number];

export function parseKind(value: unknown): AddKind | null {
	// Older links and messages still ask for a resource: it is a project that others reuse.
	return ADD_KINDS.find((kind) => kind === (value === "resource" ? "project" : value)) ?? null;
}

export interface LookAlikes {
	/** What may be the same thing as the item added. Empty for a project. */
	candidates: ListEntry[];
	/** For a project: pages of any kind with a close name, or the same address. */
	projects: ItemRef[];
}

/** Looks for what already exists, before anything is published. */
export async function findLookAlikes(
	repository: Repository, lang: Lang,
	{ kind, title, url }: { kind: AddKind; title: string; url: string | null },
): Promise<LookAlikes> {
	const atSameAddress = url ? await repository.searchItems(url) : [];
	const close = async (types: readonly ItemType[]) => {
		const found = [...atSameAddress, ...(await repository.duplicateItems(title, types))];
		return [...new Map(found.map((item): [string, ItemCard] => [item.id, item])).values()];
	};
	if (kind === "project") {
		const projects = await close(["project", "standard", ...RESOURCE_TYPES]);
		return { candidates: [], projects: projects.map((item) => itemRef(lang, item)) };
	}
	const types = kind === "standard" || kind === "build" ? [kind] : ["project" as const, ...RESOURCE_TYPES];
	const candidates = await close(types);
	return { candidates: candidates.map((item) => listEntry(lang, item)), projects: [] };
}

/** Refuses the names that could not become an address. */
export function checkNames(names: Record<string, string>): FormErrors {
	return Object.fromEntries(
		Object.entries(names)
			.filter(([, name]) => name !== "" && slugify(name) === "")
			.map(([field]) => [field, { key: "error.title.unreadable" as const }]),
	);
}

/** What the add page answers when it does not publish. */
export interface AdditionResult {
	step: "form" | "check";
	reselect: boolean;
	kind: AddKind;
	errors: FormErrors;
	values: Record<string, string>;
	check: (LookAlikes & { title: string; summary: string }) | null;
}
