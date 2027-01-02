import { marks } from "~/lib/domain/edits";
import { translationLimits, type TextLimits } from "~/lib/domain/limits";
import { pagePath } from "~/lib/i18n/paths";
import type { SectionView } from "~/lib/views/build";
import type { ItemRef } from "~/lib/views/present";
import type { Offering } from "~/lib/views/solutions";
import type { ItemActionResult } from "~/routes/item";
import { ErrorText, Field } from "./forms";
import { OfferSolution, SolutionList } from "./item-actions";
import { Progress } from "./items";
import { Markdown } from "./markdown";
import { CsrfField, useTexts } from "./shell";
import { StageIcon } from "./stage-icon";
import { EditorScript, PageField } from "./suggestions";
import { Tasks } from "./tasks";

interface BuildProps {
	expanded: string | null;
	/** The address of the group build. */
	here: string;
	limits: TextLimits;
	offering: Offering;
	/** The section whose search is on screen. */
	current: string | null;
	failed?: ItemActionResult;
}

const STATUSES = { todo: "status.todo", doing: "status.doing", done: "outcome.solved" } as const;
const statusKey = (state: SectionView["state"]) => state === "moved" || state === "stopped" ? `outcome.${state}` as const : STATUSES[state];

/** One gesture about a section, as a discreet button. */
function Gesture({ intent, target, label }: { intent: string; target: string; label: string }) {
	return (
		<form method="post">
			<CsrfField />
			<input type="hidden" name="intent" value={intent} />
			<input type="hidden" name="target" value={target} />
			<button className="as-link">{label}</button>
		</form>
	);
}

function Section({ expanded, section, here, limits, offering, current, failed: last }: BuildProps & { section: SectionView }) {
	const { t } = useTexts();
	const { ref, state, form } = section;
	const id = ref.id;
	const fieldLimits = form?.translated ? translationLimits(limits) : limits;
	const failed = last?.values.target === id ? last : undefined;
	const error = (...intents: string[]) => (failed && intents.includes(failed.intent) ? failed.errors.form : undefined);
	const editing = failed?.intent === "section" ? failed : undefined;
	const offers = current === id || failed?.intent === "solve";
	const isOpen = ref.stage === "request";
	const withdraw = section.link && (
		<form method="post">
			<CsrfField />
			<input type="hidden" name="intent" value="unlink" />
			<input type="hidden" name="link" value={`part_of:${section.link}`} />
			<input type="hidden" name="target" value={id} />
			<button className="as-link remove-section">{t("build.remove")}</button>
		</form>
	);
	return (
		<li id={`section-${id}`} >
			<h3>
				<a href={ref.href} lang={ref.titleLang ?? undefined}>{ref.title}</a>{" "}
				<span className="tag">{t(statusKey(state))}</span>
			</h3>
			<Markdown value={section.summary.text} lang={section.summary.lang} names={section.names} />
			{section.goal.text && <p className="goal"><b>{t("field.goal")}</b> <span lang={section.goal.lang}>{section.goal.text}</span></p>}
			{(section.todo.text || section.canEdit) && <details className="section-fold" open={expanded === "tasks-" + id || !!error("task","add_task")}>
				<summary>{t("task.list")}{section.taskIds.length > 0 && <span> ({section.taskIds.length})</span>}</summary>
				<Tasks ids={section.taskIds} href={ref.href} target={id} todo={section.todo.text} lang={section.todo.lang} names={section.names} canEdit={section.canEdit}
					limit={limits.goal} error={error("task", "add_task")} />
			</details>}
			{(section.solutions.length > 0 || isOpen) && <details className="section-fold" open={offers || expanded === "solutions-" + id}>
				<summary>{t("solution.list")} <span>({section.solutions.length})</span></summary>
				{section.solutions.length > 0 && <div className="offered"><SolutionList solutions={section.solutions} section={id} /></div>}
				{isOpen && <OfferSolution request={id} here={here} anchor={`solve-${id}`} params={{ section: id }}
					offering={offers ? offering : { ...offering, query: "", matches: [], chosen: null, own: offering.own.filter((one) => !section.solutions.some(({ ref: known }) => known.id === one.id)) }}
					error={error("solve")} />}
			</details>}
			<ErrorText error={error("unlink", "finish", "reopen")} />
			<div className="section-tools">
				{form && (
					<details className="fill-in" open={Boolean(editing)}>
						<summary>{t("build.edit")}</summary>
						<form method="post" className="stack wide">
							<CsrfField />
							<input type="hidden" name="intent" value="section" />
							<input type="hidden" name="target" value={id} />
							<input type="hidden" name="lang" value={form.lang} />
							<input type="hidden" name="shown" value={editing?.values.shown ?? marks({ summary: form.summary, goal: form.goal, todo: form.todo })} />
							<Field id={`summary-${id}`} name="summary" label={t("field.summary")} rows={3} required maxLength={fieldLimits.summary}
								error={editing?.errors.summary} defaultValue={editing?.values.summary ?? form.summary} />
							<Field id={`goal-${id}`} name="goal" label={t("field.goal")} rows={2} maxLength={fieldLimits.goal}
								error={editing?.errors.goal} defaultValue={editing?.values.goal ?? form.goal} />
							<Field id={`todo-${id}`} name="todo" label={t("field.todo")} rows={4} maxLength={fieldLimits.listField}
								error={editing?.errors.todo} defaultValue={editing?.values.todo ?? form.todo} />
							<ErrorText error={editing?.errors.form} />
							<button>{t("edit.button")}</button>
						</form>
						{withdraw}
					</details>
				)}
				<a href={`${ref.href}#discussion`}>{t("discussion.title")}</a>
				{section.canFinish && <Gesture intent="finish" target={id} label={t("build.finish")} />}
				{section.canReopen && <Gesture intent="reopen" target={id} label={t("stage.reopen")} />}
				{!form && withdraw}
			</div>
		</li>
	);
}

/** The requests of a group build, each with its goal, its tasks and its solutions. */
export function BuildSections({ build, sections, toGather, canArrange, ...props }: BuildProps & {
	build: string;
	sections: SectionView[];
	/** The open requests this person can add. */
	toGather: ItemRef[];
	canArrange: boolean;
}) {
	const { t } = useTexts();
	const done = sections.filter(({ state }) => state === "done").length;
	const closed = sections.filter(({ state }) => state === "moved" || state === "stopped").length;
	const error = props.failed?.intent === "add_section" ? props.failed.errors.form : undefined;
	return (
		<section aria-labelledby="sections" className="build">
			<div className="section-head">
				<h2 id="sections">{t("build.sections")}</h2>
				{sections.length > 0 && <span className="meta"><Progress done={done} closed={closed} total={sections.length} /></span>}
			</div>
			{sections.length === 0 && <p className="empty">{t("build.empty")}</p>}
			<ol className="build-sections">
				{sections.map((section) => <Section key={section.ref.id} section={section} {...props} />)}
			</ol>
			{canArrange && (
				<div className="add-section">
					<h3>{t("build.add")}</h3>
					<div className="row">
						{toGather.length > 0 && (
							<form method="post" className="gather">
								<CsrfField />
								<input type="hidden" name="intent" value="add_section" />
								<label htmlFor="gather" className="visually-hidden">{t("build.search")}</label>
								<PageField id="gather" pages={toGather} requests />
								<button>{t("build.add_button")}</button>
							</form>
						)}
						<a className="gesture" href={pagePath("add", { kind: "missing", forBuild: build })}><StageIcon name="add" size={17} /> {t("add.link.missing")}</a>
					</div>
					<ErrorText error={error} />
				</div>
			)}
			<EditorScript />
		</section>
	);
}
