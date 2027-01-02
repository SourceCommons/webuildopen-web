import { DomainError } from "./errors";
import { isPeople, isResource, type Item, type ItemType, type Verb } from "./types";

type Shape = Pick<Item, "id" | "type" | "isMissing" | "outcome">;

const WORKS: readonly ItemType[] = ["project", "code", "data", "api", "model"];

function isWork(item: Shape): boolean {
	return WORKS.includes(item.type);
}

/** Can `from` be linked to `to` with this verb? Only looks at the two types. */
export function verbAllowed(from: Shape, verb: Verb, to: Shape): boolean {
	if (from.id === to.id) return false;
	switch (verb) {
		case "needs":
			return from.type === "project" && !from.isMissing && to.isMissing && !to.outcome;
		case "solves":
			return isWork(from) && !from.isMissing && !from.outcome && to.isMissing && !to.outcome;
		case "follows":
			return isWork(from) && to.type === "standard" && !to.isMissing;
		case "maintained_by":
			return !isPeople(from.type) && isPeople(to.type);
		case "uses":
			return isWork(from) && !from.isMissing && isWork(to) && !to.isMissing;
		case "derived_from":
			return (
				!to.isMissing &&
				((isWork(from) && isWork(to)) || (from.type === "standard" && to.type === "standard"))
			);
		case "part_of":
			return (
				(isWork(from) && isWork(to)) ||
				(from.type === "standard" && to.type === "standard") ||
				(from.type === "person" && to.type === "organization") ||
				// A request becomes a section of an open group build.
				(from.isMissing && !from.outcome && to.type === "build" && !to.outcome)
			);
	}
}

/** Verbs that only the people who maintain the starting item may declare. */
export function needsMaintainer(verb: Verb): boolean {
	return verb === "uses" || verb === "needs";
}

export interface VerbChoice {
	verb: Verb;
	/** "out" reads "here → other", "in" reads "other → here". */
	direction: "out" | "in";
}

/** From the most to the least likely verb, for each kind of target. */
function likelihood(from: Shape, to: Shape): Verb[] {
	if (to.isMissing) return ["needs", "part_of"];
	if (to.type === "standard") return ["follows", "derived_from", "part_of"];
	if (isPeople(to.type)) return from.type === "person" ? ["part_of"] : ["maintained_by"];
	if (isResource(to.type)) return ["uses", "derived_from", "part_of"];
	return ["part_of", "uses", "derived_from"];
}

/** Every verb that makes sense between two items, the best guess first. */
export function suggestVerbs(here: Shape, other: Shape): VerbChoice[] {
	// Around a request, each side either needs an answer or offers one.
	if (here.isMissing || other.isMissing) {
		const verbs = (["needs", "solves"] as const);
		return [
			...verbs.filter((verb) => verbAllowed(here, verb, other)).map((verb): VerbChoice => ({ verb, direction: "out" })),
			...verbs.filter((verb) => verbAllowed(other, verb, here)).map((verb): VerbChoice => ({ verb, direction: "in" })),
		];
	}
	const out = likelihood(here, other)
		.filter((verb) => verbAllowed(here, verb, other))
		.map((verb): VerbChoice => ({ verb, direction: "out" }));
	const incoming = likelihood(other, here)
		.filter((verb) => verbAllowed(other, verb, here))
		.map((verb): VerbChoice => ({ verb, direction: "in" }));
	// A project declares what it uses: on a resource page, "used by" comes first.
	const declared = here.type === "project" ? [] : incoming.filter(({ verb }) => needsMaintainer(verb));
	return [...declared, ...out, ...incoming.filter((choice) => !declared.includes(choice))];
}

/** Throws an explained refusal when a link breaks one of the rules. */
export function checkLink(
	from: Shape,
	verb: Verb,
	to: Shape,
	context: { exists: boolean; maintainsFrom: boolean; mayEditFrom: boolean },
): void {
	if (from.id === to.id) throw new DomainError("error.link.self");
	if (!verbAllowed(from, verb, to)) {
		if (verb === "needs") throw new DomainError("error.link.needs");
		if (verb === "solves") throw new DomainError("error.solution");
		if (verb === "follows") throw new DomainError("error.link.follows");
		if (verb === "maintained_by") throw new DomainError("error.link.maintained_by");
		throw new DomainError("error.link.types");
	}
	if (context.exists) throw new DomainError("error.link.duplicate");
	// Who may name a maintainer is another rule, checked where people are known.
	// Anyone signed in can point to a solution.
	const mayDeclare = verb === "maintained_by" || verb === "solves" || (needsMaintainer(verb) ? context.maintainsFrom : context.mayEditFrom);
	if (!mayDeclare) throw new DomainError("error.link.not_yours");
}
