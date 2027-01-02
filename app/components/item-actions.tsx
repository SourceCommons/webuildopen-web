import { type ReactNode, useId } from "react";
import type { FormError } from "~/lib/http/forms";
import { pagePath } from "~/lib/i18n/paths";
import type { ItemRef } from "~/lib/views/present";
import { EditorScript, ProjectField } from "./suggestions";
import { ErrorText } from "./forms";
import { CsrfField, useTexts } from "./shell";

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
					<ProjectField id={id} projects={projects} />
					<EditorScript />
				</>
			)}
			<button className="primary">{button}</button>
			{only && !second && <span className="meta">{only.title}</span>}
			<ErrorText error={error} />
		</form>
	);
}

/** "Add a project to this request": the gesture the whole site is built around. */
export function AlsoNeeded({
	viewer, here, helpHref, buildHref, count, error, removal, request, proposal,
}: {
	viewer: { openNeed: boolean; projects: number; canNeed: ItemRef[]; alreadyNeeds: { ref: ItemRef; link: string }[] } | null;
	here: string;
	request: string;
	proposal: { query: string; projects: { id: string; title: string; href: string; label: string }[] };
	/** Where to write what one can bring. */
	helpHref: string;
	/** Where to open a group build, for the people who can. */
	buildHref?: string;
	count: number;
	error?: FormError;
	/** Why a project could not be taken back. */
	removal?: FormError;
}) {
	const { lang, t, plural } = useTexts();
	const id = useId();
	const choices = viewer?.canNeed ?? [];
	return (
		<div className="request-actions">
			<div className="response-actions">
				<a className="button primary" href={helpHref}>{t("need.help")}</a>
				<details id="propose" className="fill-in" open={!!proposal.query}>
					<summary>{t("solution.offer")}</summary>
					<form action={here + "#propose"} className="row">
						<div className="suggestions">
							<label htmlFor="solution-search" className="visually-hidden">{t("solution.search")}</label>
							<input id="solution-search" type="search" name="propose" autoComplete="off" required maxLength={200}
								placeholder={t("solution.search")} defaultValue={proposal.query}
								data-endpoint={`/${lang}/actions/projects`} data-none={t("solution.none")} />
						</div>
						<button>{t("link.find")}</button>
					</form>
					<div className="project-results" role="status">
						{proposal.query && !proposal.projects.length && t("solution.none")}
						{proposal.projects.map(project =>
							<a key={project.id} href={here + "?solution=" + encodeURIComponent(project.id) + "#reply"}>{project.title} · {project.label}</a>)}
					</div>
					<div className="row">
						<a href={pagePath(lang, "add", { kind: "project", forRequest: request })}>{t("solution.new")}</a>
						<a href={pagePath(lang, "add", { kind: "resource", forRequest: request })}>{t("add.link.resource")}</a>
					</div>
				</details>
			</div>
			<div className="request-support">
				{!viewer && <a href={pagePath(lang, "signIn", { next: here })}>{t("need.button")}</a>}
				{viewer && (
					<details id="need" className="fill-in" open={viewer.openNeed || !!error || !!removal}>
						<summary>{t("need.button")}</summary>
						{!viewer.projects && (
							<a href={pagePath(lang, "add", { kind: "project", forRequest: "needs:" + request })}>{t("add.link.project")}</a>
						)}
						{choices.length > 0 && (
							<form method="post" className="action">
								<CsrfField />
								<input type="hidden" name="intent" value="need" />
								<label className="visually-hidden" htmlFor={id}>{t("need.which")}</label>
								<ProjectField id={id} projects={choices} value={choices.length === 1 ? choices[0]?.id : undefined} />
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
					</details>
				)}
				{count > 0 && <span className="total">{plural("need.joined", count)}</span>}
				{buildHref && <a href={buildHref}>{t("stage.open")}</a>}
			</div>
			<EditorScript />
		</div>
	);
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
