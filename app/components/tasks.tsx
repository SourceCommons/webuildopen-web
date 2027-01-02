import { useId } from "react";
import { tasksOf } from "~/lib/domain/tasks";
import type { FormError } from "~/lib/http/forms";
import type { ItemRef } from "~/lib/views/present";
import { ErrorText } from "./forms";
import { Markdown } from "./markdown";
import { CsrfField, useTexts } from "./shell";

/** What is left to do. The people who can edit the request tick a task or add one in place. */
export function Tasks({ ids, href, target, todo, lang, names, seen, canEdit, limit, error }: {
	ids: string[];
	href: string;
	target: string;
	todo: string;
	lang?: string;
	names?: (readonly [string, ItemRef])[];
	seen?: Set<string>;
	canEdit: boolean;
	limit: number;
	error?: FormError;
}) {
	const { t } = useTexts();
	const id = useId();
	const tasks = tasksOf(todo);
	const label = (text: string) => <Markdown value={text} names={names} lang={lang} seen={seen} />;
	return <>
		{tasks && (ids.length > 0 || canEdit || tasks.some(({ done }) => done)) ? (
			<ul className="tasks" lang={lang}>
				{tasks.map((task) => (
					<li key={task.place} className={task.done ? "done" : undefined}>
						{canEdit ? (
							<form method="post">
								<CsrfField />
								<input type="hidden" name="intent" value="task" />
								<input type="hidden" name="target" value={target} />
								<input type="hidden" name="place" value={task.place} />
								<input type="hidden" name="label" value={task.label} />
								<button type="submit" role="checkbox" aria-checked={task.done} aria-label={task.label} name="done" value={task.done ? "no" : "yes"} />
							</form>
						) : <span className="box" role="img" aria-label={t(task.done ? "task.done" : "task.open")} />}
						<div>{ids[task.place - 1]
							? <a href={href + "?task=" + ids[task.place - 1]}><Markdown linkLabel value={task.label} lang={lang} /></a>
							: label(task.label)}</div>
					</li>
				))}
			</ul>
		) : todo && <Markdown list value={todo} names={names} lang={lang} seen={seen} />}
		{canEdit && (
			<details className="fill-in" open={!!error}>
				<summary>{t("task.add")}</summary>
				<form method="post" className="add-task">
					<CsrfField />
					<input type="hidden" name="intent" value="add_task" />
					<input type="hidden" name="target" value={target} />
					<label htmlFor={id} className="visually-hidden">{t("field.task")}</label>
					<input id={id} name="label" maxLength={limit} autoComplete="off" required />
					<button>{t("build.add_button")}</button>
				</form>
			</details>
		)}
		<ErrorText error={error} />
	</>;
}
