import { RESOURCE_TYPES } from "../domain/types";
import type { Item } from "../domain/types";
import type { ItemFilter } from "../repository/types";

/** What each list of the site holds. */
export const LISTS = {
	missing: { stage: "request" },
	builds: { stage: "build" },
	// Code, data, an API or a model on its own is a project that others reuse.
	projects: { missing: false, types: ["project", ...RESOURCE_TYPES] },
	standards: { missing: false, types: ["standard"] },
	people: { missing: false, types: ["person", "organization"] },
} as const satisfies Record<string, ItemFilter>;
export type ListKey = keyof typeof LISTS;

/** What a list of requests or of group builds can also show. */
export const STATES = { missing: ["live", "closed"], builds: ["closed"] } as const;
export type PastState = (typeof STATES)["missing"][number];

/** What was closed goes back to the list it was in. */
export const wasIn = (key: "missing" | "builds") => (item: Pick<Item, "type">) => (item.type === "build") === (key === "builds");
