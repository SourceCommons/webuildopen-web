/** One line of "left to do". The database counts and reads them in the same way. */
export interface Task {
	/** Its place among the written lines, from 1. */
	place: number;
	label: string;
	done: boolean;
}

const MARK = /^\s*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]?\]\s*)?/;
/** Titles, quotes, code, tables and lists within lists are a text, not a list of tasks. */
const PROSE = /^(?:\s*(?:#{1,6}\s|>|`{3}|~{3}|\||={3,}|-{3,}$)|\t| {2,}\S)/;

const written = (todo: string) => todo.split(/\r?\n/).filter((one) => one.trim() !== "");

/** The tasks of a list, or null when the text is more than a list. */
export function tasksOf(todo: string): Task[] | null {
	const lines = written(todo);
	if (lines.length === 0 || lines.some((one) => PROSE.test(one))) return null;
	return lines.map((one, index) => {
		const mark = MARK.exec(one)?.[0] ?? "";
		return { place: index + 1, label: one.slice(mark.length).trim(), done: /\[[xX]\]/.test(mark) };
	});
}

/** The same text with one task ticked, or not any more. */
export function tick(todo: string, place: number, done: boolean): string {
	let seen = 0;
	return todo.split(/\r?\n/).map((one) => {
		if (one.trim() === "" || ++seen !== place) return one;
		return (done ? "- [x] " : "- ") + one.replace(MARK, "");
	}).join("\n");
}
