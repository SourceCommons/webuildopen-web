import { type ReactNode, useId } from "react";
import type { FormError } from "~/lib/http/forms";
import { pagePath } from "~/lib/i18n/paths";
import type { ItemRef } from "~/lib/views/present";
import type { Offering, Solution } from "~/lib/views/solutions";
import { EditorScript, PageField } from "./suggestions";
import { ErrorText } from "./forms";
import { ItemLink } from "./items";
import { CsrfField, useShell, useTexts } from "./shell";
import { StageIcon } from "./stage-icon";

/** One project goes in a hidden field, several in a list to pick from. */
function ProjectForm({
	intent, projects, label, button, error,
}: {
	intent: string;
	projects: ItemRef[];
	label: ReactNode;
	button: string;
	error?: FormError;
}) {
	const id = useId();
	const [only, second] = projects;
	return (
		<form method="post" className="action">
			<CsrfField />
			<input type="hidden" name="intent" value={intent} />
			{only && !second ? (
				<input type="hidden" name="project" value={only.id} />
			) : (
				<>
					<label htmlFor={id}>{label}</label>
					<PageField id={id} pages={projects} />
					<EditorScript />
				</>
			)}
			<button className="primary">{button}</button>
			{only && !second && <span className="meta">{only.title}</span>}
			<ErrorText error={error} />
		</form>
	);
}

/** Point to a page that answers a request: one's own, one found by its name, or a new one. */
export function OfferSolution({ request, here, anchor, params = {}, offering, error }: {
	request: string;
	/** The page that shows the form, and the place to come back to on it. */
	here: string;
	anchor: string;
	/** On a group build: which section. */
	params?: Record<string, string>;
	offering: Offering;
	error?: FormError;
}) {
	const { t } = useTexts();
	const signedIn = Boolean(useShell()?.user);
	const { query, matches, chosen, own } = offering;
	const id = useId();
	const to = (values: Record<string, string>) => `${here}?${new URLSearchParams({ ...params, ...values })}#${anchor}`;
	const pages = (list: Offering["own"]) => list.map((page) =>
		<a key={page.id} href={to({ solution: page.id })}>{page.title} · {page.label}</a>);
	return (
		<details name={anchor === "solve" ? "respond" : undefined} id={anchor} className="fill-in offer" open={!!query || !!chosen || !!error}>
			<summary>{t("solution.offer")}</summary>
			{chosen ? (
				<form method="post" className="stack">
					<CsrfField />
					<input type="hidden" name="intent" value="solve" />
					<input type="hidden" name="target" value={request} />
					<input type="hidden" name="solution" value={chosen.id} />
					<p><a href={chosen.href}>{chosen.title}</a> · {chosen.label}</p>
					<div className="row">
						{signedIn ? <button className="primary">{t("solution.confirm")}</button>
							: <a className="button primary" href={pagePath("signIn", { next: to({ solution: chosen.id }) })}>{t("solution.confirm")}</a>}
						<a href={to({})}>{t("solution.change")}</a>
					</div>
					<ErrorText error={error} />
				</form>
			) : <>
				<ErrorText error={error} />
				{own.length > 0 && !query && <div className="own-pages"><b>{t("solution.own")}</b>{pages(own)}</div>}
				<form action={`${here}#${anchor}`} className="row">
					{Object.entries(params).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
					<div className="suggestions">
						<label htmlFor={id} className="visually-hidden">{t("solution.search")}</label>
						<input id={id} className="solution-search" type="search" name="propose" autoComplete="off" required maxLength={200}
							placeholder={t("solution.search")} defaultValue={query} data-to={to({ solution: "" })}
							data-endpoint={`/actions/projects`} data-none={t("solution.none")} />
					</div>
					<button>{t("link.find")}</button>
				</form>
				<div className="project-results" role="status">{query && !matches.length ? t("solution.none") : pages(matches)}</div>
				<div className="row">
					<a href={pagePath("add", { kind: "project", forRequest: request })}>{t("add.link.project")}</a>
				</div>
			</>}
		</details>
	);
}

/** The two things someone can say about a request: "here is a solution" or "I need it too". */
export function RequestActions({
	viewer, here, request, offering, offerError, count, error, removal, joinError,
}: {
	viewer: {
		openNeed: boolean; canNeed: ItemRef[]; alreadyNeeds: { ref: ItemRef; link: string }[];
		/** The group builds this person can add the request to. Null when they cannot move it. */
		builds: ItemRef[] | null;
	} | null;
	here: string;
	request: string;
	offering: Offering;
	offerError?: FormError;
	count: number;
	error?: FormError;
	/** Why a project could not be taken back. */
	removal?: FormError;
	joinError?: FormError;
}) {
	const { t, plural } = useTexts();
	const id = useId();
	const choices = viewer?.canNeed ?? [];
	return (
		<div className="request-actions">
			<div className="response-actions">
				<OfferSolution request={request} here={here} anchor="solve" offering={offering} error={offerError} />
				{!viewer ? <a className="gesture" href={pagePath("signIn", { next: `${here}?need=1#need` })}><StageIcon name="use" size={17} /> {t("need.button")}</a> : (
					<details name="respond" id="need" className="fill-in" open={viewer.openNeed || !!error || !!removal}>
						<summary className="gesture"><StageIcon name="use" size={17} /> {t("need.button")}</summary>
						{choices.length > 0 && (
							<form method="post" className="action">
								<CsrfField />
								<input type="hidden" name="intent" value="need" />
								<label className="visually-hidden" htmlFor={id}>{t("need.which")}</label>
								<PageField id={id} pages={choices} value={choices.length === 1 ? choices[0]?.id : undefined} />
								<button>{t("need.associate")}</button>
								<ErrorText error={error} />
							</form>
						)}
						{viewer.alreadyNeeds.map(({ ref, link }) => (
							<form method="post" key={ref.id}>
								<CsrfField />
								<input type="hidden" name="intent" value="unlink" />
								<input type="hidden" name="link" value={`needs:${link}`} />
								<input type="hidden" name="place" value="needs" />
								<button className="as-link">{t("need.remove", { project: ref.title })}</button>
							</form>
						))}
						<ErrorText error={removal} />
						<p><a href={pagePath("add", { kind: "project", forRequest: "needs:" + request })}>{t("add.link.project")}</a></p>
					</details>
				)}
			</div>
			<div className="request-support">
				{count > 0 && <span className="total">{plural("count.needed", count)}</span>}
				{viewer?.builds && viewer.builds.length > 0 && (
					<details className="fill-in" open={!!joinError}>
						<summary>{t("build.join")}</summary>
						<form method="post" className="action">
							<CsrfField />
							<input type="hidden" name="intent" value="join_build" />
							<label className="visually-hidden" htmlFor={`${id}-build`}>{t("stage.build")}</label>
							<select id={`${id}-build`} name="build" required>
								{viewer.builds.map((build) => <option key={build.id} value={build.id}>{build.title}</option>)}
							</select>
							<button>{t("build.add_button")}</button>
							<ErrorText error={joinError} />
						</form>
					</details>
				)}
				{viewer?.builds && <a href={pagePath("add", { kind: "build", section: request })}>{t("add.link.build")}</a>}
			</div>
			<EditorScript />
		</div>
	);
}

/** What was offered to a request, each with its own way out. */
export function SolutionList({ solutions, section }: { solutions: Solution[]; section?: string }) {
	const { t } = useTexts();
	const group = (start: number, size: number): ReactNode => <>
		<ul className="solutions">
			{solutions.slice(start, start + size).map(({ ref, link }) => (
				<li key={ref.id}>
					<ItemLink item={ref} tags />
					{link && (
						<form method="post">
							<CsrfField />
							<input type="hidden" name="intent" value="unlink" />
							<input type="hidden" name="link" value={`solves:${link}`} />
							{section && <input type="hidden" name="target" value={section} />}
							<button className="as-link" aria-label={t("solution.remove", { name: ref.title })}>{t("solution.remove_button")}</button>
						</form>
					)}
				</li>
			))}
		</ul>
		{start + size < solutions.length && <details className="fill-in more-solutions">
			<summary>{t("solution.more")}</summary>
			{group(start + size, 10)}
		</details>}
	</>;
	return group(0, 5);
}

/** Once a piece exists, each project says for itself that it now uses it. */
export function ConfirmUse({
	item, projects, error,
}: {
	item: ItemRef;
	projects: ItemRef[];
	error?: FormError;
}) {
	const { t } = useTexts();
	return (
		<div className="notice">
			<p>{t("confirm.text", { title: item.title })}</p>
			<ProjectForm
				intent="confirm" projects={projects} label={t("need.which")} button={t("confirm.button")} error={error}
			/>
		</div>
	);
}
