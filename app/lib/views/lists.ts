import { RESOURCE_TYPES } from "../domain/types";
import { wasBuild } from "../domain/stages";
import type { Item } from "../domain/types";
import type { ItemFilter } from "../repository/types";

/** What each list of the site holds. */
export const LISTS = {
	missing: { stage: "request" },
	builds: { stage: "build" },
	projects: { missing: false, types: ["project"] },
	resources: { missing: false, types: RESOURCE_TYPES },
	standards: { missing: false, types: ["standard"] },
	people: { missing: false, types: ["person", "organization"] },
} as const satisfies Record<string, ItemFilter>;
export type ListKey = keyof typeof LISTS;

/** What a list of requests or of group builds can also show. */
export const STATES = { missing: ["closed"], builds: ["live", "closed"] } as const;
export type PastState = (typeof STATES)["builds"][number];

/** Each page goes back to the list it was in before it went live or was closed. */
export const wasIn = (key: "missing" | "builds") => (item: Item) => wasBuild(item) === (key === "builds");
