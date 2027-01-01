import { nextStages, type Outcome, type Stage, STAGES, stageOf } from "../domain/stages";
import type { Item } from "../domain/types";
import type { RevisionView } from "./revisions";

export interface JourneyStep {
	stage: Stage;
	state: "done" | "now" | "next";
	at?: string;
	author?: RevisionView["author"];
	outcome?: Outcome;
	/** Where the result is, or where the work goes on. */
	url?: string | null;
	/** What else happened during this step, most recent first. */
	others: RevisionView[];
}

/**
 * The stages a request went through, where it stands and what can follow. A step that
 * was undone leaves the path and joins the details of the one before. Null for a page
 * that never was a request.
 */
export function journey(
	item: Pick<Item, "id" | "createdAt" | "isMissing" | "stage" | "outcome" | "url" | "movedUrl">, revisions: RevisionView[],
): JourneyStep[] | null {
	const now = stageOf(item);
	if (now === null) return null;
	const path: (JourneyStep & { event?: RevisionView })[] = [{ stage: "request", state: "done", at: item.createdAt, others: [] }];
	const here = () => path[path.length - 1]!;
	const back = (left: Stage) => {
		while (path.length > 1 && here().stage === left) {
			const gone = path.pop()!;
			here().others.push(...(gone.event ? [gone.event] : []), ...gone.others);
		}
	};
	for (const one of revisions.toReversed()) {
		const own = one.item.id === item.id;
		if (own && one.kind === "created") {
			Object.assign(path[0]!, { at: one.at, author: one.author });
			continue;
		}
		const reached = own && (one.kind === "built" ? "live" : one.kind === "stage_changed" && (one.move === "build" || one.move === "closed") && one.move);
		if (reached) {
			path.push({ stage: reached, state: "done", at: one.at, author: one.author, outcome: one.outcome, url: one.url, event: one, others: [] });
			continue;
		}
		if (own && one.kind === "stage_changed") back(one.move === "request" ? "build" : "closed");
		here().others.push(one);
	}
	// The page has the last word, whatever its history kept.
	while (path.length > 1 && STAGES.indexOf(here().stage) > STAGES.indexOf(now)) back(here().stage);
	if (here().stage !== now) path.push({ stage: now, state: "done", others: [] });
	Object.assign(here(), { state: "now" }, now === "closed" && { outcome: item.outcome, url: item.movedUrl }, now === "live" && { url: item.url });
	return [
		...path.map(({ event: _event, ...step }) => ({ ...step, others: step.others.toReversed() })),
		...nextStages(item).map((stage): JourneyStep => ({ stage, state: "next", others: [] })),
	];
}
