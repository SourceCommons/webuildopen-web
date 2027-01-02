import { mayEdit } from "../domain/edits";
import { tasksOf } from "../domain/tasks";
import { allFields } from "../domain/search";
import { type Outcome, stageOf } from "../domain/stages";
import { isLang, type ItemCard, type Lang, type Link, type Profile, type WritingLang } from "../domain/types";
import type { Repository } from "../repository/types";
import { lookupNames } from "./item-page";
import { firstWritten, type ItemRef, itemRef, localize } from "./present";
import { namesIn } from "./rich-text";
import type { Solution } from "./solutions";

interface Written {
	text: string;
	lang?: WritingLang;
}

/** One request inside its group build, with everything there is to do about it. */
export interface SectionView {
	ref: ItemRef;
	/** Started once a task is done or a solution is suggested. Solved once it is live or closed for that reason. */
	state: "todo" | "doing" | "done" | Exclude<Outcome, "solved">;
	summary: Written;
	goal: Written;
	todo: Written;
	taskIds: string[];
	names: (readonly [string, ItemRef])[];
	solutions: Solution[];
	/** The link with the group build, for the people who can take the request out. */
	link: string | null;
	canEdit: boolean;
	canFinish: boolean;
	canReopen: boolean;
	/** The words of the form, in the language that will be saved. */
	form: { lang: Lang; translated: boolean; summary: string; goal: string; todo: string } | null;
}

function stateOf(item: ItemCard, todo: string): SectionView["state"] {
	if (item.outcome && item.outcome !== "solved") return item.outcome;
	if (stageOf(item) !== "request") return "done";
	return item.solutions?.length || tasksOf(todo)?.some(({ done }) => done) ? "doing" : "todo";
}

/** The language in which a page is edited from here: the one on screen. */
export function editedLang(lang: Lang, item: ItemCard): Lang {
	const { state, from } = localize(lang, item.text);
	return state === "pending" && isLang(from) ? from : lang;
}

const byDate = (a: Link, b: Link) => a.at.localeCompare(b.at);

/** The pages offered to a request, each with the link that holds it. */
export function solutionsOf(
	lang: Lang, request: ItemCard, links: Link[], items: Map<string, ItemCard>, canTakeOut: (link: Link) => boolean,
): Solution[] {
	return (request.solutions ?? []).flatMap((id) => {
		const work = items.get(id);
		const link = links.find((one) => one.verb === "solves" && one.from === id && one.to === request.id);
		return work ? [{ ref: itemRef(lang, work), link: link && canTakeOut(link) ? link.id : null }] : [];
	});
}

/** Everything a group build shows about its requests, in the order they were added. */
export async function buildSections(
	repository: Repository, lang: Lang, build: ItemCard, links: Link[], user: Profile | null,
): Promise<{ sections: SectionView[]; neededBy: ItemRef[] }> {
	const parts = links.filter((link) => link.verb === "part_of" && link.to === build.id).toSorted(byDate);
	const ids = parts.map((link) => link.from);
	const around = ids.length ? await repository.linksOf(ids) : [];
	const [requests, taskIds] = await Promise.all([repository.getItems(ids), repository.taskIds(ids)]);
	const items = await repository.getItems([...around.flatMap((link) => [link.from, link.to]), ...[...requests.values()].flatMap((one) => one.solutions ?? [])]);
	const lookup = await lookupNames(repository, lang, [...requests.values()].flatMap((one) => allFields(one).flatMap((f) => [f.summary, f.goal ?? "", f.todo])));
	const open = !build.outcome;
	const arranges = open && !!user && !!build.canArrange;
	const needing = new Map<string, ItemRef>();
	const sections = parts.flatMap((link): SectionView[] => {
		const item = requests.get(link.from);
		if (!item) return [];
		const { fields, lang: shown } = localize(lang, item.text);
		const edited = editedLang(lang, item);
		const words = localize(edited, item.text).fields;
		const canEdit = arranges && item.isMissing && !item.outcome;
		const leads = !!user && (!!item.canManage || (!item.managed && item.createdBy === user.id));
		const neededBy = around.filter((one) => one.verb === "needs" && one.to === item.id).flatMap((one) => {
			const project = items.get(one.from);
			return project ? [itemRef(lang, project)] : [];
		});
		for (const ref of neededBy) needing.set(ref.id, ref);
		const todo = firstWritten(lang, item.text, "todo");
		const goal = firstWritten(lang, item.text, "goal");
		return [{
			ref: itemRef(lang, item), state: stateOf(item, todo.text),
			summary: { text: fields.summary, lang: shown === lang ? undefined : shown }, goal, todo, taskIds: taskIds[item.id] ?? [],
			names: namesIn([fields.summary, goal.text, todo.text]).flatMap((name) => {
				const ref = lookup(name);
				return ref ? [[name, ref] as const] : [];
			}),
			solutions: solutionsOf(lang, item, around, items, (one) => arranges || leads || one.by === user?.id),
			link: open && (arranges || leads) ? link.id : null,
			canEdit, canFinish: canEdit, canReopen: arranges && !!item.outcome,
			form: canEdit ? { lang: edited, translated: edited !== item.text.lang, summary: words.summary, goal: words.goal ?? "", todo: words.todo } : null,
		}];
	});
	return { sections, neededBy: [...needing.values()] };
}

/** The open requests this person can bring into a group build, those of the same communities first. */
export async function requestsToGather(repository: Repository, user: Profile | null, spaces: string[]): Promise<ItemCard[]> {
	const open = await repository.listItems({ stage: "request" });
	const near = (item: ItemCard) => Number(item.spaces.some((space) => spaces.includes(space)));
	return open.filter((item) => !item.buildId && mayEdit(item, [], user)).toSorted((a, b) => near(b) - near(a) || b.neededBy - a.neededBy);
}
