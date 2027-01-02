import { NETWORKS } from "~/lib/domain/team";
import { choices, invitees, firstId, kinds, rowNames, type Answers, type ExpertPage, type Question, type Settings } from "~/lib/domain/experts";
import { CsrfField, TextToCopy, useShell, useTexts } from "./shell";

function QuestionEditor({ q, i, count }: { q: Question; i: number; count: number }) {
	const { t } = useTexts();
	return <fieldset className="question-editor" id={"question-" + i}>
		<legend>{t("expert.label", { number: i + 1 })}</legend>
		<input type="hidden" name="question" value={q.id} />
		<div className="question-fields">
			<input name={"label" + i} aria-label={t("expert.label", { number: i + 1 })} maxLength={300}
				defaultValue={q.label} placeholder={q.id === firstId ? t("expert.default") : undefined} />
			<select className="question-type" aria-label={t("expert.type")} name={"kind" + i} defaultValue={q.type}>
				{kinds.map(type => <option key={type} value={type}>{t(`expert.type.${type}`)}</option>)}
			</select>
		</div>
		<div className="question-fields">
			<label className="field question-rows">{t("expert.rows")}<span className="star-hint"> {t("expert.optional")}</span>
				<textarea rows={3} name={"rows" + i} defaultValue={q.rows.join("\n")} /></label>
			<label className="field question-options">
				<span className="options-default">{t("expert.options")}</span>
				<span className="options-columns">{t("expert.columns")}</span>
				<span className="options-scale">{t("expert.ends")}</span>
				<textarea rows={3} name={"options" + i} defaultValue={q.options.join("\n")} />
			</label>
		</div>
		<div className="question-flags">
			{(["required","show","card","stats","team"] as const).map(flag => <label key={flag} className={"choice flag-" + flag}>
				<input name={flag + i} type="checkbox" defaultChecked={flag === "stats" && q.type === "text" || q[flag]} />{t(`expert.${flag}`)}
			</label>)}
		</div>
		{count > 1 && <div className="expert-links">
			{i > 0 && <button className="as-link" name="action" value={"up:" + i} formNoValidate>{t("expert.up")}</button>}
			<button className="as-link" name="action" value={"remove:" + i} formNoValidate>{t("expert.remove")}</button>
		</div>}
	</fieldset>;
}

export function QuestionnaireEditor({ config, message }: { config: Settings; message: string }) {
	const people = invitees(config);
	if (!people.length) people.push({ network:"site", identifier:"" });
	const { t } = useTexts();
	return <form method="post" className="questionnaire editor">
		<CsrfField />
		<input type="hidden" name="version" value={config.version} />
		{config.publish && <input type="hidden" name="publish" value="yes" />}
		<label className="field">{t("expert.criteria")}
			<textarea name="criteria" rows={3} maxLength={1500} defaultValue={config.criteria} placeholder={t("expert.placeholder")} />
		</label>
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
		{config.questions.map((q, i) => <QuestionEditor key={q.id} q={q} i={i} count={config.questions.length} />)}
		<div className="row">
			<button name="action" value="save" className="primary"><span className="save-invites">{t("expert.invite_save")}</span><span className="save-questions">{t("edit.button")}</span></button>
			{config.questions.length < 24 && <button className="as-link" name="action" formNoValidate value="append"
				formAction={"#question-" + config.questions.length}>{t("expert.add")}</button>}
		</div>
	</form>;
}

function AnswerField({ q, values }: { q: Question; values: string[] }) {
	const { t } = useTexts();
	const rows = rowNames(q);
	const options = choices(q);
	const label = q.label || t("expert.default");
	const visibility = q.team ? "expert.team" : q.show ? "expert.public" : q.stats ? "expert.anonymous_stats" : "expert.internal";
	return <fieldset className="expert-question">
		<legend>{label}{q.required && <span aria-label={t("expert.required")}>&nbsp;*</span>}</legend>
		<p className="meta">{t(visibility)}{!q.required && " · " + t("expert.optional")}</p>
		{q.type === "text" && <textarea rows={5} name={q.id} aria-label={label} defaultValue={values[0]} required={q.required} maxLength={4000} />}
		{q.type === "rank" && <>
			<p>{t("expert.rank")}</p>
			{rows.map((row,i) => <label className="rank" key={row}>
				<select name={q.id + "." + i} required={q.required} defaultValue={values[i] ?? ""}>
					<option value="">–</option>
					{options.map(value => <option key={value}>{value}</option>)}
				</select>{row}
			</label>)}
		</>}
		{q.type === "matrix" && <div className="matrix">
			<table><thead><tr><td aria-label={label} />{options.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
				<tbody>{rows.map((row,i) => <tr key={row}>
					<th scope="row">{row}</th>
					{options.map(column => <td key={column}><label><input type="radio" aria-label={row + " · " + column}
						name={q.id + "." + i} required={q.required} value={column} defaultChecked={values[i] === column} /></label></td>)}
				</tr>)}</tbody>
			</table>
		</div>}
		{q.type === "stars" && rows.map((row,i) => <fieldset key={row} className="rating">
			<legend className={row ? undefined : "visually-hidden"}>{row || label}</legend>
			{options.map(value => <label key={value}><input type="radio" name={q.id + "." + i} value={value}
				aria-label={value + " / 5"} required={q.required} defaultChecked={values[i] === value} /><span aria-hidden="true">★</span></label>)}
		</fieldset>)}
		{q.type === "scale" && <div className="scale">
			<div>{options.map(value => <label key={value}>
				<input type="radio" name={q.id} value={value} required={q.required} defaultChecked={values.includes(value)} /><span>{value}</span>
			</label>)}</div>
			<div className="meta"><span>{q.options[0]}</span><span>{q.options[1]}</span></div>
		</div>}
		{(q.type === "single" || q.type === "multiple") && options.map(value => <label key={value} className="choice">
			<input type={q.type === "single" ? "radio" : "checkbox"} name={q.id} value={value}
				required={q.type === "single" && q.required} defaultChecked={values.includes(value)} />{value}
		</label>)}
	</fieldset>;
}

export function Questionnaire({ data, values, answers, photos, here }: {
	data: ExpertPage; values: Record<string,string>; answers: Answers; photos: boolean; here: string;
}) {
	const { t } = useTexts();
	const user = useShell()?.user;
	const networks = (["github","x"] as const).filter(provider => data.identity[provider]);
	const professional = values.identity === "organization";
	return <form className="questionnaire" method="post" encType="multipart/form-data">
		<CsrfField />
		<input type="hidden" name="version" value={data.settings.version} />
		{data.settings.questions.map(q => <AnswerField key={q.id} q={q} values={answers[q.id] ?? []} />)}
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
