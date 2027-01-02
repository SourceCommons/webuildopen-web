import type { Item } from "./types";

/** A request goes live. A group build gathers requests. Both can be closed. */
export const STAGES = ["request", "build", "live", "closed"] as const;
export type Stage = (typeof STAGES)[number];

/** The stages of a request, then those of a group build, in order. */
export const REQUEST_STAGES = ["request", "live", "closed"] as const satisfies Stage[];
const BUILD_STAGES = ["build", "closed"] as const satisfies Stage[];

export const OUTCOMES = ["solved", "moved", "stopped"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** What someone asks for: close the page or open it again. */
export const MOVES = ["closed", "open"] as const;
export type Move = (typeof MOVES)[number];

type Staged = Pick<Item, "type" | "isMissing" | "stage" | "outcome">;

/** Where a page stands. Null for a project or a resource that never was a request. */
export function stageOf({ type, isMissing, stage, outcome }: Staged): Stage | null {
	if (outcome) return "closed";
	if (type === "build") return "build";
	return stage ?? (isMissing ? "request" : null);
}

/** The path of a page, from its first stage to the last. */
export const stagesOf = ({ type }: Pick<Item, "type">): readonly Stage[] => type === "build" ? BUILD_STAGES : REQUEST_STAGES;

/** What can still come, in order. */
export function nextStages(item: Staged): Stage[] {
	const now = stageOf(item);
	return now === null ? [] : stagesOf(item).slice(stagesOf(item).indexOf(now) + 1);
}
