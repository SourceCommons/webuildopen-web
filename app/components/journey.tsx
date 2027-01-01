import type { ReactNode } from "react";
import { OUTCOMES, type Outcome, type Stage, STAGES } from "~/lib/domain/stages";
import { RESOURCE_TYPES } from "~/lib/domain/types";
import type { TextLimits } from "~/lib/domain/limits";
import { formatDate } from "~/lib/i18n/messages";
import type { stageRights } from "~/lib/views/item-page";
import type { JourneyStep } from "~/lib/views/journey";
import type { ItemActionResult } from "~/routes/item";
import { ErrorText, Field } from "./forms";
import { ExternalLink, Verified } from "./items";
import { RevisionList } from "./revisions";
import { CsrfField, useTexts } from "./shell";
import { StageIcon } from "./stage-icon";

const toneOfStage = (stage: Stage) => `tone-${stage === "request" ? "missing" : stage}`;

/** The three ways a page can end, in the same words everywhere. */
function Endings() {
	const { t } = useTexts();
	return (
		<ul className="endings">
			{OUTCOMES.map((name) => <li key={name}><StageIcon name={name} size={18} /> {t(`journey.${name}`)}</li>)}
		</ul>
	);
}

function Gesture({ intent, children }: { intent: string; children: ReactNode }) {
	return (
		<form method="post" className="stack">
			<CsrfField />
			<input type="hidden" name="intent" value={intent} />
			{children}
		</form>
	);
}

interface GestureProps {
	rights: ReturnType<typeof stageRights>;
	failed?: ItemActionResult;
	limits: TextLimits;
}

/** What this person can do to reach a stage, next to that stage. */
function Reach({ stage, rights, failed: last, limits }: GestureProps & { stage: Stage }) {
	const { t } = useTexts();
	const failed = (intent: string) => (last?.intent === intent ? last : undefined);
	if (stage === "build" && rights.open) {
		const error = failed("open");
		return (
			<details className="more" open={Boolean(error)}>
				<summary>{t("stage.open")}</summary>
				<Gesture intent="open">
					<Field id="goal" name="goal" label={t("field.goal")} hint={t("stage.goal_hint")} required maxLength={limits.goal} rows={2}
						error={error?.errors.goal} defaultValue={error?.values.goal} />
					<button className="primary">{t("stage.open_button")}</button>
				</Gesture>
			</details>
		);
	}
	if (stage === "live" && rights.launch) {
		const error = failed("built");
		return (
			<details className="more" open={Boolean(error)}>
				<summary>{t("built.open")}</summary>
				<Gesture intent="built">
					<Field id="built-url" name="url" type="url" label={t("built.url")} error={error?.errors.url}
						defaultValue={error?.values.url} maxLength={limits.url} required />
					<div className="field">
						<label htmlFor="built-type">{t("built.type")}</label>
						<select id="built-type" name="type" defaultValue={error?.values.type}>
							{RESOURCE_TYPES.map((type) => <option key={type} value={type}>{t(`type.${type}`)}</option>)}
							<option value="project">{t("type.project")}</option>
						</select>
					</div>
					<Field id="built-license" name="license" label={t("form.license")} hint={t("form.license_hint")}
						error={error?.errors.license} defaultValue={error?.values.license} maxLength={limits.license} />
					<button>{t("built.button")}</button>
				</Gesture>
			</details>
		);
	}
	if (stage === "closed" && rights.close) {
		const error = failed("close");
		return (
			<details className="more" open={Boolean(error)}>
				<summary>{t("stage.close")}</summary>
				<Gesture intent="close">
					<fieldset className="endings-choice">
						<legend>{t("stage.close_why")}</legend>
						{OUTCOMES.map((name: Outcome) => (
							<label className="choice" key={name}>
								<input type="radio" name="outcome" value={name} required defaultChecked={error?.values.outcome === name} />
								<span className="outcome">{t(`outcome.${name}`)}</span>
							</label>
						))}
					</fieldset>
					<ErrorText error={error?.errors.outcome} />
					<Field id="moved-url" name="url" type="url" label={t("stage.moved_url")}
						error={error?.errors.url} defaultValue={error?.values.url} maxLength={limits.url} />
					<button>{t("stage.close_button")}</button>
				</Gesture>
			</details>
		);
	}
	return null;
}

/** Where a request stands, what it went through and what can follow. */
export function Journey({ steps, goal, goalLang, ...gestures }: GestureProps & {
	steps: JourneyStep[]; goal: string; goalLang?: string;
}) {
	const { lang, t, plural } = useTexts();
	const { rights } = gestures;
	return (
		<ol className="journey">
			{steps.map(({ stage, state, at, author, outcome, url, others }) => (
				<li key={stage} className={`${state} ${toneOfStage(stage)}`} aria-current={state === "now" ? "step" : undefined}>
					<StageIcon name={stage} size={24} />
					<div>
						<h2>{t(`stage.${stage}`)}{outcome && <span className="ending"><StageIcon name={outcome} size={18} /> {t(`outcome.${outcome}`)}</span>}</h2>
						{at && (
							<p className="meta">
								<time dateTime={at}>{formatDate(lang, at)}</time>
								{author && <>{" · "}{author.href ? <a href={author.href}>{author.name}</a> : author.name}{author.verified && <Verified />}</>}
							</p>
						)}
						{stage === "build" && state !== "next" && goal && (
							<p><b>{t("field.goal")}</b> <span lang={goalLang}>{goal}</span></p>
						)}
						{url && <p><ExternalLink href={url} /></p>}
						{state === "next" && stage !== "request" && <p>{t(`journey.${stage}`)}</p>}
						{state === "next" && stage === "closed" && <Endings />}
						{state === "next" && <Reach stage={stage} {...gestures} />}
						{others.length > 0 && (
							<details className="more">
								<summary>{plural("journey.others", others.length)}</summary>
								<RevisionList revisions={others} />
							</details>
						)}
						{state === "now" && ((stage === "build" && rights.undo) || (stage === "closed" && rights.reopen)) && (
							<Gesture intent={stage === "build" ? "undo" : "reopen"}>
								<button className="as-link">{t(stage === "build" ? "stage.undo" : "stage.reopen")}</button>
							</Gesture>
						)}
					</div>
				</li>
			))}
		</ol>
	);
}

/** The same four stages, told once with an example. */
export function JourneyGuide() {
	const { t } = useTexts();
	return (
		<ol className="journey">
			{STAGES.map((stage) => (
				<li key={stage} className={`done ${toneOfStage(stage)}`}>
					<StageIcon name={stage} size={24} />
					<div>
						<h3>{t(`stage.${stage}`)}</h3>
						<p>{t(stage === "closed" ? "journey.closed" : `about.journey.${stage}`)}</p>
					</div>
				</li>
			))}
		</ol>
	);
}
