import { defaultCriteria } from "~/lib/i18n/expert-criteria";
import { QuestionEditor } from "./expert-editor";
import { AnswerFields } from "./expert-fields";
import { NETWORKS } from "~/lib/domain/team";
import { invitees, type Answers, type ExpertPage, type Settings } from "~/lib/domain/experts";
import { CsrfField, TextToCopy, useShell, useTexts } from "./shell";

export function QuestionnaireEditor({ config, message }: { config: Settings; message: string }) {
	const people = invitees(config);
	if (!people.length) people.push({ network:"site", identifier:"" });
	const { t,lang } = useTexts();
	const defaults = defaultCriteria(lang);
	return <form method="post" className="questionnaire editor" id="form-editor"
		data-add={t("expert.add_option")} data-option={t("expert.option",{number:"#"} )} data-remove={t("expert.remove")} data-list={t("expert.bulk")}>
		<CsrfField />
		<input type="hidden" name="version" value={config.version} />
		{config.publish && <input type="hidden" name="publish" value="yes" />}
		<div className="field criteria-editor" id="criteria">
			<div className="row">
				<label htmlFor="criteria-text">{t("expert.criteria")}</label>
				<button name="action" type="submit" value="defaults" formNoValidate formAction="#criteria"
					className="as-link" hidden={!config.criteria || !config.open}>{t("expert.reset_criteria")}</button>
			</div>
			<textarea id="criteria-text" name="criteria" rows={config.open && !config.criteria ? 6 : 3} maxLength={1500}
				data-default={defaults} defaultValue={config.criteria || (config.open ? defaults : "")} placeholder={t("expert.placeholder")} />
		</div>
		<fieldset className="expert-access">
			<legend>{t("expert.access")}</legend>
			<div className="row">
				<label className="choice"><input type="radio" name="access" value="open" defaultChecked={config.open} />{t("expert.open")}</label>
				<label className="choice"><input type="radio" name="access" value="target" defaultChecked={!config.open} />{t("expert.target")}</label>
			</div>
			<div className="invitation" id="invitees">
				<strong>{t("expert.invitees")}</strong>
				<p className="meta">{t("expert.invitation")}</p>
				{people.map(({ network, identifier }, i) => <div key={i} className="invitee">
					<select aria-label={t("team.network")} name="network" defaultValue={network}>
						{NETWORKS.map(key => <option key={key} value={key}>
							{key === "site" ? "We Build Open" : key === "github" ? "GitHub" : key === "x" ? "X" : t("team.email")}
						</option>)}
					</select>
					<input id={"invitee-" + i} data-people={t("mention.pick")} name="identifier" aria-label={t("team.identifier")} maxLength={254} autoComplete="off"
						autoCapitalize="none" spellCheck={false} placeholder={t("team.placeholder")} defaultValue={identifier}
						data-handle={t("team.handle")} data-email={t("team.email")} />
					{(people.length > 1 || identifier) && <button className="as-link" name="action" value={"forget:" + i}
						formNoValidate formAction="#invitees" aria-label={t("expert.remove")} title={t("expert.remove")}>×</button>}
				</div>)}
				{people.length < 50 && <button className="as-link" name="action" formNoValidate value="invite" formAction="#invitees">
					+ {t("expert.another")}
				</button>}
				<details className="fill-in"><summary>{t("expert.invite_copy")}</summary>
					<TextToCopy event="expert-invitation" label={t("expert.invite_copy")}>{message}</TextToCopy>
				</details>
			</div>
		</fieldset>
		<div className="expert-toolbar">
			<label className="field">{t("expert.form_lang")}
				<select name="language" defaultValue={config.language ?? "auto"}>
					<option value="auto">{t("expert.auto")}</option>
					<option value="fr">Français</option><option value="en">English</option>
				</select>
			</label>
			<div className="field">
				<span>{t("expert.preview")}</span>
				<div className="row">
					{(["fr","en"] as const).map(code=><button key={code} formNoValidate name="action" className="as-link"
						value={"preview:"+code} formAction="#preview">{code==="fr" ? "Français" : "English"}</button>)}
				</div>
			</div>
		</div>
		{config.questions.map((q,i)=><QuestionEditor key={q.id} q={q} i={i} questions={config.questions} />)}
		<div className="row">
			<button name="action" value="save" className="primary"><span className="save-invites">{t("expert.invite_save")}</span><span className="save-questions">{t("edit.button")}</span></button>
			{config.questions.length < 24 && <button className="as-link" name="action" formNoValidate value="append"
				formAction={"#question-" + config.questions.length}>{t("expert.add")}</button>}
		</div>
	</form>;
}

export function Questionnaire({ data, values, answers, photos, here }: {
	data: ExpertPage; values: Record<string,string>; answers: Answers; photos: boolean; here: string;
}) {
	const { t, lang } = useTexts();
	const user = useShell()?.user;
	const networks = (["github","x"] as const).filter(provider => data.identity[provider]);
	const professional = values.identity === "organization";
	return <form className="questionnaire" method="post" encType="multipart/form-data">
		<CsrfField />
		<input type="hidden" name="version" value={data.settings.version} />
		<AnswerFields settings={data.settings} answers={answers} lang={lang} />
		{data.settings.questions.some(q=>q.rules?.length) && <noscript>
			<button name="action" value="refresh" formNoValidate>{t("expert.update")}</button>
		</noscript>}
		<fieldset className="expert-sign">
			<legend>{t("expert.sign")}</legend>
			<label className="field">{t("expert.name")}<input name="name" maxLength={80} required defaultValue={values.name ?? user?.name} /></label>
			<div className="row">
				<label className="choice"><input type="radio" name="identity" value="personal" defaultChecked={!professional} />{t("expert.individual")}</label>
				<label className="choice"><input type="radio" name="identity" value="organization" defaultChecked={professional} />{t("expert.professional")}</label>
			</div>
			<div className="personal">
				{!!networks.length && <label className="field">{t("expert.account")}
					<select name="provider" defaultValue={values.provider || (values.proof ? "website" : networks[0])}>
						{networks.map(key => <option key={key} value={key}>{key === "github" ? "GitHub" : "X"} · @{data.identity[key]}</option>)}
						<option value="website">{t("expert.website")}</option>
					</select>
				</label>}
				<label className="field proof-link">{t("expert.proof")}<input name="proof" inputMode="url" maxLength={300} defaultValue={values.proof} /></label>
			</div>
			<div className="professional">
				<label className="field">{t("expert.organization")}<input name="organization" maxLength={120} defaultValue={values.organization} /></label>
				<label className="field">{t("expert.work_email")}<input name="email" inputMode="email" readOnly={!!user}
					defaultValue={user ? data.identity.email : values.email} maxLength={254} /></label>
				<p className="meta">{t(user && data.identity.email ? "expert.privacy" : "expert.verified_login")}</p>
				{user && <a href={here}>{t("expert.switch")}</a>}
			</div>
			{photos && <label className="field">{t("expert.photo")}<input type="file" name="photo" accept="image/webp,image/png,image/jpeg" /></label>}
		</fieldset>
		<button className="primary">{t(user ? "expert.send" : "expert.login")}</button>
	</form>;
}
