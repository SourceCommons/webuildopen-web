import type { ReactNode } from "react";
import { LIMITS } from "~/lib/domain/limits";
import type { FormErrors } from "~/lib/http/forms";
import type { ItemRef } from "~/lib/views/present";
import { ErrorText, Field } from "./forms";
import { CsrfField, useTexts } from "./shell";

export interface CommunityManagement {
	sentences: { fr: string; en: string };
	backdrop: string | null;
	/** Left out in the demo, which keeps no file. */
	canPaint: boolean;
	/** Null for the people who help without choosing who else does. */
	members: { id: string; name: string; admin: boolean }[] | null;
	isHelper: boolean;
	pages: ItemRef[];
}

function Part({ title, intent, file, children }: { title: string; intent: string; file?: boolean; children: ReactNode }) {
	return (
		<form method="post" className="stack" encType={file ? "multipart/form-data" : undefined}>
			<h3>{title}</h3>
			<CsrfField />
			<input type="hidden" name="intent" value={intent} />
			{children}
		</form>
	);
}

/** Everything that the people who run a community can change, folded at the end of its page. */
export function CommunityManager({ management, failed }: {
	management: CommunityManagement;
	failed?: { intent: string; errors: FormErrors; values: Record<string, string> };
}) {
	const { t } = useTexts();
	const { sentences, backdrop, canPaint, members, isHelper, pages } = management;
	const error = (intent: string) => <ErrorText error={failed?.intent === intent ? failed.errors.form : undefined} />;
	const typed = failed?.intent === "describe" ? failed : undefined;
	const others = members?.filter(({ admin }) => !admin) ?? [];
	return (
		<details className="community-manager" id="manage" open={Boolean(failed)}>
			<summary>{t("space.manage")}</summary>
			<div className="parts">
				<Part title={t("space.describe")} intent="describe">
					{(["fr", "en"] as const).map((code) => (
						<Field key={code} id={`sentence-${code}`} name={code} lang={code} label={t(`space.sentence_${code}`)} rows={2} maxLength={LIMITS.sentence}
							error={typed?.errors[code]} defaultValue={typed?.values[code] ?? sentences[code]} />
					))}
					{error("describe")}
					<button>{t("edit.button")}</button>
				</Part>
				{canPaint && (
					<div>
						<Part title={t("space.backdrop")} intent="backdrop" file>
							<input type="hidden" name="previous" value={backdrop ?? ""} />
							<div className="field">
								<label htmlFor="backdrop">{t("space.backdrop_file")}</label>
								<p className="hint" id="backdrop-hint">{t("space.backdrop_hint")}</p>
								<input id="backdrop" name="backdrop" type="file" accept="image/svg+xml,.svg" required aria-describedby="backdrop-hint" />
							</div>
							{error("backdrop")}
							<button>{t(backdrop ? "space.backdrop_replace" : "space.backdrop_add")}</button>
						</Part>
						{backdrop && (
							<form method="post">
								<CsrfField />
								<input type="hidden" name="intent" value="unpaint" />
								<input type="hidden" name="previous" value={backdrop} />
								<button className="as-link">{t("space.backdrop_remove")}</button>
								{error("unpaint")}
							</form>
						)}
					</div>
				)}
				{members && (
					<div>
						<Part title={t("space.admins")} intent="name">
							{others.length > 0 ? <>
								<div className="field">
									<label htmlFor="member">{t("space.admin_choose")}</label>
									<select id="member" name="member" required defaultValue="">
										<option value="" disabled>{t("space.admin_pick")}</option>
										{others.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
									</select>
								</div>
								<button>{t("space.admin_add")}</button>
							</> : <p className="hint">{t("space.admin_none")}</p>}
							{error("name")}
						</Part>
						{members.filter(({ admin }) => admin).map(({ id, name }) => (
							<form method="post" key={id}>
								<CsrfField />
								<input type="hidden" name="intent" value="unname" />
								<input type="hidden" name="member" value={id} />
								{name} <button className="as-link">{t("space.admin_remove", { name })}</button>
							</form>
						))}
					</div>
				)}
				{isHelper && (
					<form method="post">
						<CsrfField />
						<input type="hidden" name="intent" value="step_down" />
						<button className="as-link">{t("space.step_down")}</button>
						{error("step_down")}
					</form>
				)}
				{pages.length > 0 && (
					<Part title={t("space.leave_out")} intent="leave_out">
						<div className="field">
							<label htmlFor="left-page">{t("space.leave_out_page")}</label>
							<p className="hint" id="left-page-hint">{t("space.leave_out_hint")}</p>
							<select id="left-page" name="page" required defaultValue="" aria-describedby="left-page-hint">
								<option value="" disabled>{t("space.leave_out_pick")}</option>
								{pages.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
							</select>
						</div>
						{error("leave_out")}
						<button>{t("space.leave_out_button")}</button>
					</Part>
				)}
			</div>
		</details>
	);
}
