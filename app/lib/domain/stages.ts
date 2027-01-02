import type { Item } from "./types";

/** A request can become a group build, then go live. Every one of them can be closed. */
export const STAGES = ["request", "build", "live", "closed"] as const;
export type Stage = (typeof STAGES)[number];

export const OUTCOMES = ["solved", "moved", "stopped"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** What someone asks for: undo a group build opened by mistake, close the page or open it again. */
export const MOVES = ["request", "closed", "open"] as const;
export type Move = (typeof MOVES)[number];

/** Count distinct projects and resources, even when proposed more than once. */
export const WORKS_TO_BUILD = 2;

type Staged = Pick<Item, "isMissing" | "stage" | "outcome">;

/** Where a page stands. Null for a project or a resource that never was a request. */
export function stageOf({ isMissing, stage, outcome }: Staged): Stage | null {
	if (outcome) return "closed";
	return stage ?? (isMissing ? "request" : null);
}

/** Whether several projects built it together, or are building it. */
export function wasBuild({ stage, text }: Pick<Item, "stage" | "text">): boolean {
	const texts = [text.original, ...Object.values(text.translations).map(({ fields }) => fields)];
	return stage === "build" || (stage === "live" && texts.some(({ goal }) => goal));
}

/** What can still come, in order. */
export function nextStages(item: Staged): Stage[] {
	const now = stageOf(item);
	return now === null ? [] : STAGES.slice(STAGES.indexOf(now) + 1);
}
