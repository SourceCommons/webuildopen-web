import { choices, firstId, kinds, type Question } from "~/lib/domain/experts";
import { dependsOn, formats, operations } from "~/lib/domain/expert-logic";
import { useTexts } from "./shell";

function Conditions({ q, earlier, i }: { q:Question; earlier:Question[]; i:number }) {
	const { t } = useTexts();
	const rules = q.rules ?? [];
	const anchor = "#question-" + i;
	const count = rules.filter(r=>!r.choice).length;
	return <div className="logic">
		{rules.length>0 && <div className="rule-block">
			{count>0 && <div className="row">
				<strong>{t("expert.condition")}</strong>
				{count>1 && <select name={"join"+i} aria-label={t("expert.condition")} defaultValue={q.any ? "any" : "all"}>
					<option value="all">{t("expert.all")}</option><option value="any">{t("expert.any")}</option>
				</select>}
			</div>}
			{rules.map((r,j)=>{
				const parent = earlier.find(a=>a.id===r.source);
				const list = "rule-"+i+"-"+j;
				return <div key={j}>
					{r.choice ? <label className="choice-condition">{t("expert.target_option")}
						<select name={"target"+i} defaultValue={r.choice}>
							{!q.options.includes(r.choice) && <option value={r.choice}>{r.choice}</option>}
							{q.options.map((value,n)=><option key={n} value={value}>{value}</option>)}
						</select>
						{t("expert.when")}
					</label> : <input type="hidden" name={"target"+i} value="" />}
					<div className="expert-rule">
						<select name={"source"+i} aria-label={t("expert.source")} defaultValue={r.source}>
							{earlier.map((a,k)=><option key={a.id} value={a.id}>{k+1}. {a.label || t("expert.default")}</option>)}
						</select>
						<select name={"op"+i} aria-label={t("expert.operator")} defaultValue={r.op}>
							{operations.map(op=><option value={op} key={op}>{t(`expert.op.${op}`)}</option>)}
						</select>
						<input name={"match"+i} aria-label={t("expert.compare")} list={list} maxLength={160}
							autoComplete="off" defaultValue={r.value} placeholder={t("expert.compare")} />
						<datalist id={list}>{parent && choices(parent).map(value=><option key={value} value={value}>{value}</option>)}</datalist>
						<button className="as-link" name="action" value={"unrule:"+i+":"+j} formNoValidate
							formAction={anchor} aria-label={t("expert.remove")}>×</button>
					</div>
				</div>;
			})}
		</div>}
		{earlier.length>0 && count<6 && <button className="as-link" name="action" formNoValidate
			value={"rule:"+i} formAction={anchor}>+ {t("expert.rule")}</button>}
		{earlier.length>0 && <button className="as-link option-rule" name="action" formNoValidate
			value={"filter:"+i} formAction={anchor}>+ {t("expert.choice_rule")}</button>}
	</div>;
}

export function QuestionEditor({ q, i, questions, survey=false }: {survey?:boolean; q:Question; i:number; questions:Question[] }) {
	const { t } = useTexts();
	const count = questions.length;
	const tool = (name:"up"|"down"|"duplicate"|"remove",index:number) =>
		<button className="as-link" name="action" value={name+":"+i} formAction={"#question-"+index} formNoValidate>{t(`expert.${name}`)}</button>;
	return <fieldset className="question-editor" id={"question-"+i}>
		<legend>{t("expert.label", { number:i+1 })}</legend>
		<input type="hidden" name="question" value={q.id} />
		<div className="question-fields">
			<input name={"label"+i} aria-label={t("expert.label", { number:i+1 })} maxLength={300}
				defaultValue={q.label} required={survey} placeholder={!survey && q.id===firstId ? t("expert.default") : t("expert.label",{number:i+1})} />
			<select className="question-type" aria-label={t("expert.type")} name={"kind"+i} defaultValue={q.type}>
				{kinds.map(type=><option key={type} value={type}>{t(`expert.type.${type}`)}</option>)}
			</select>
		</div>
		<div className="question-fields">
			<input name={"hint"+i} aria-label={t("expert.hint")} placeholder={t("expert.hint")} maxLength={500} defaultValue={q.hint} />
			<select name={"format"+i} className="expert-format" aria-label={t("expert.format")} defaultValue={q.format ?? "long"}>
				{formats.map(type=><option key={type} value={type}>{t(`expert.format.${type}`)}</option>)}
			</select>
		</div>
		<div className="question-fields">
			<label className="field question-rows">{t("expert.rows")}<span className="star-hint"> {t("expert.optional")}</span>
				<textarea rows={3} name={"rows"+i} defaultValue={q.rows.join("\n")} /></label>
			<div className="field question-options">
				<label htmlFor={"options"+i}>
					<span className="options-default">{t("expert.options")}</span>
					<span className="options-columns">{t("expert.columns")}</span>
					<span className="options-scale">{t("expert.ends")}</span>
				</label>
				<textarea rows={3} id={"options"+i} name={"options"+i} defaultValue={q.options.join("\n")} />
			</div>
		</div>
		<div className="question-flags">
			<label className="choice"><input name={"required"+i} type="checkbox" defaultChecked={q.required} />{t("expert.required")}</label>
			<label className="choice allow-other"><input name={"other"+i} type="checkbox" defaultChecked={q.other} />{t("expert.allow")}</label>
			<details className="choice-bounds" open={!!(q.min || q.max)}>
				<summary>{t("expert.bounds")}</summary>
				<div className="row">{(["min","max"] as const).map(key=><label key={key}>
					{t(`expert.${key}`)} <input type="number" name={key+i} min={1} max={25} defaultValue={q[key]} />
				</label>)}</div>
			</details>
		</div>
		<div className="question-flags visibility" role="group" aria-label={t("expert.visibility")}>
			{survey ? <label className="choice"><input name={"show"+i} type="checkbox" defaultChecked={q.show}/>{t("expert.share_answer")}</label> : (["show","card","stats","team"] as const).map(flag=><label key={flag} className={"choice flag-"+flag}>
				<input name={flag+i} type="checkbox" defaultChecked={flag==="stats" && q.type==="text" || q[flag]} />{t(`expert.${flag}`)}
			</label>)}
		</div>
		<Conditions i={i} q={q} earlier={questions.slice(0,i)} />
		<div className="expert-links">
			{i>0 && !dependsOn(q,questions[i-1]) && tool("up",i-1)}
			{i<count-1 && !dependsOn(questions[i+1],q) && tool("down",i+1)}
			{count<24 && tool("duplicate",i+1)}
			{count>1 && !questions.some(child=>dependsOn(child,q)) && tool("remove",Math.max(0,i-1))}
		</div>
	</fieldset>;
}
