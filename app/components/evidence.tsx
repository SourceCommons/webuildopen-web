import { policies, proofIcons, standardProofs, type Evidence, type Settings } from "~/lib/domain/experts";
import type { Lang } from "~/lib/domain/types";
import { t as translate } from "~/lib/i18n/messages";
import { useTexts } from "./shell";

const drawings={
	hat:"M2 9l10-5 10 5-10 5z M6 11v6q6 5 12 0v-6 M22 9v8",
	at:"M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M16 8v6c0 5 6 2 6-2a10 10 0 1 0-4 8",
	certificate:"M4 17H2V4h20v13h-3 M6 8h12 M6 12h3 M17 14a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M12 17v5l2-2 2 2v-5",
	shield:"M12 2l9 4v5q0 7-9 11-9-4-9-11V6z M8 12l3 3 5-6",
	badge:"M19 9a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M8 15l-2 7 6-3 6 3-2-7",
	check:"M4 12l5 5L20 6",
	building:"M3 21h18M5 21V3h14v18M9 7h1m4 0h1M9 11h1m4 0h1M9 15h1m4 0h1M12 18v3",
	book:"M12 6q-5-3-10-1v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
	link:"M10 14l4-4M8 11l-4 4a4 4 0 0 0 6 6l4-4M10 7l4-4a4 4 0 0 1 6 6l-4 4",
	globe:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M2 12h20 M12 2q-9 10 0 20 9-10 0-20",
	briefcase:"M2 7h20v14H2z M8 7V3h8v4 M2 12h20 M12 11v3",
};
function Icon({icon}:{icon:typeof proofIcons[number]}) {
	return icon==="x" || icon==="github" || icon==="email" || icon==="linkedin" ?
		<img src={"/providers/"+(icon==="linkedin" ? "linkedin_oidc" : icon)+".svg"} width="17" height="17" alt="" /> :
		<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={drawings[icon]} /></svg>;
}

function list(config:Settings):Evidence[] {
	return config.proofs ?? standardProofs.map(kind=>({kind}));
}

export function EvidenceEditor({config,linkedin}:{config:Settings;linkedin:boolean}) {
	const {t}=useTexts();
	const proofs=list(config);
	return <>
		<div className="field criteria-editor">
			<label htmlFor="criteria-text">{t("expert.who")}</label>
			<textarea id="criteria-text" name="criteria" rows={2} maxLength={1500} defaultValue={config.criteria} placeholder={t("expert.placeholder")} />
		</div>
		<fieldset className="proofs" id="proofs">
			<legend>{t("expert.proofs")}</legend>
			<label className="field">{t("expert.checks")}
				<select name="checks" defaultValue={config.checks ?? "any"}>
					{policies.map(key=>{
						const off=!linkedin && (key==="linkedin" || key==="either");
						return <option key={key} value={key} disabled={off}>{t(`expert.policy.${key}`)}{off && " · "+t("expert.soon")}</option>;
					})}
				</select>
			</label>
			<div className="proof-options">
				{standardProofs.map(kind=><label key={kind} className="choice">
					<input type="checkbox" name={"proof-"+kind} defaultChecked={proofs.some(p=>p.kind===kind)} />
					<Icon icon={kind}/><span>{t(`expert.default.${kind}`)}</span>
				</label>)}
				{proofs.filter(p=>p.kind==="custom").map((p,i)=><div key={i} className="custom-proof">
					<details className="proof-picker">
						<summary aria-label={t("expert.icon")}><Icon icon={p.icon}/></summary>
						<div>{proofIcons.map(icon=><label key={icon} title={t(`expert.icon.${icon}`)}>
							<input type="radio" name={"icon"+i} value={icon} aria-label={t(`expert.icon.${icon}`)} defaultChecked={icon===p.icon}/>
							<Icon icon={icon}/>
						</label>)}</div>
					</details>
					<input type="text" name="proof-text" maxLength={300} required aria-label={t("expert.custom_proof")} placeholder={t("expert.custom_proof")} defaultValue={p.text}/>
					<button className="as-link" name="action" value={"remove-proof:"+i} formNoValidate formAction="#proofs" aria-label={t("expert.remove")}>×</button>
				</div>)}
				{proofs.length<16 && <button className="as-link" name="action" value="add-proof" formNoValidate formAction="#proofs">+ {t("expert.add_proof")}</button>}
			</div>
			<p className="meta work-note">{t("expert.work_note")}</p>
			<p className="meta linkedin-note">{t("expert.linkedin_note")}</p>
		</fieldset>
	</>;
}

export function Criteria({settings,lang}:{settings:Settings;lang:Lang}) {
	const text=settings.translatedCriteria?.to===lang ? settings.translatedCriteria.text : settings.criteria;
	const policy=settings.checks ?? "any";
	const proofs=policy==="any" ? list(settings) : [];
	return <section className="expert-criteria">
		{text && <><h2>{translate(lang,"expert.who")}</h2><p className="expert-lines">{text}</p></>}
		{(proofs.length>0 || policy!=="any") && <><h2>{translate(lang,"expert.proofs")}</h2>
			<ul>
				{proofs.map((p,i)=><li key={i}>
					<Icon icon={p.kind==="custom" ? p.icon : p.kind}/>
					<span>{p.kind==="custom" ? p.translated?.to===lang ? p.translated.text : p.text : translate(lang,`expert.default.${p.kind}`)}</span>
				</li>)}
				{(policy==="work" || policy==="either") && <li><Icon icon="email"/>{translate(lang,"expert.work_note")}</li>}
				{(policy==="linkedin" || policy==="either") && <li><Icon icon="linkedin"/>{translate(lang,"expert.linkedin_note")}</li>}
			</ul>
		</>}
		<p className="criterion-review">{translate(lang,"expert.default.review")}</p>
	</section>;
}
