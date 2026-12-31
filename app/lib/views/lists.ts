import { RESOURCE_TYPES } from "../domain/types";
import type { ItemFilter } from "../repository/types";

/** What each list of the site holds. */
export const LISTS = {
	missing: { missing: true },
	projects: { missing: false, types: ["project"] },
	resources: { missing: false, types: RESOURCE_TYPES },
	standards: { missing: false, types: ["standard"] },
	people: { missing: false, types: ["person", "organization"] },
} as const satisfies Record<string, ItemFilter>;
export type ListKey = keyof typeof LISTS;
