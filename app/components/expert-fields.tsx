import { choices, rowNames, type Answers, type Question, type Settings } from "~/lib/domain/experts";
import { hiddenChoices, isShown, isWriteIn, otherKey } from "~/lib/domain/expert-logic";
import type { Lang } from "~/lib/domain/types";
import { t as translate, type MessageKey, type Params } from "~/lib/i18n/messages";
import { criteriaLines, defaultCriteria } from "~/lib/i18n/expert-criteria";
import { OriginalSwitch } from "./original";

export function wording(q:Question, lang:Lang) {
	return q.translated?.to===lang ? q.translated : q;
}
export function choiceLabel(q:Question, value:string, lang:Lang) {
	const index = q.options.indexOf(value);
	return index<0 || q.type==="rank" || q.type==="scale" ? value : wording(q,lang).options[index] ?? value;
}
export function rowLabels(q:Question, lang:Lang) {
	const display = wording(q,lang);
	return q.type==="rank" ? display.options : display.rows.length ? display.rows : rowNames(q);
}

function AnswerField({q,values,active,lang,hidden}: {hidden:Set<string>; q:Question; values:string[]; active:boolean; lang:Lang}) {
	const t = (key:MessageKey,params?:Params) => translate(lang,key,params);
	const display = wording(q,lang);
	const rows = rowLabels(q,lang);
	const options = choices(q);
	const label = display.label || t("expert.default");
	const visibility = q.team ? "expert.team" : q.show ? "expert.public" : q.stats ? "expert.anonymous_stats" : "expert.internal";
	const custom = values.filter(v=>isWriteIn(q,v)).map(v=>v.slice(otherKey.length));
	const required = q.required && !q.rules?.length;
	return <fieldset className="expert-question" hidden={!active} disabled={!active} data-question={q.id}
		data-rules={q.rules?.length ? JSON.stringify(q.rules) : undefined} data-any={q.any ? "yes" : undefined}
		data-required={q.required ? "yes" : undefined}>
		<legend>{label}{q.required && <span aria-label={t("expert.required")}>&nbsp;*</span>}</legend>
		{display.hint && <p className="question-hint">{display.hint}</p>}
		<p className="meta">{t(visibility)}{!q.required && " · "+t("expert.optional")}
			{q.min && " · "+t("expert.at_least",{n:q.min})}{q.max && " · "+t("expert.at_most",{n:q.max})}</p>
		{q.type==="text" && (!q.format || q.format==="long" ?
			<textarea rows={5} name={q.id} aria-label={label} defaultValue={values[0]} required={required} maxLength={4000} /> :
			<input type={q.format==="short" ? "text" : q.format} className="expert-input" step={q.format==="number" ? "any" : undefined}
				name={q.id} aria-label={label} defaultValue={values[0]} required={required} maxLength={240} />)}
		{q.type==="rank" && <>
			<p>{t("expert.rank")}</p>
			{rows.map((row,i)=><label className="rank" key={i}>
				<select name={q.id+"."+i} required={required} defaultValue={values[i] ?? ""}>
					<option value="">–</option>
					{options.map(value=><option key={value}>{value}</option>)}
				</select>{row}
			</label>)}
		</>}
		{q.type==="matrix" && <div className="matrix">
			<table><thead><tr><td aria-label={label} />{options.map(column=><th scope="col" key={column}>{choiceLabel(q,column,lang)}</th>)}</tr></thead>
				<tbody>{rows.map((row,i)=><tr key={i}>
					<th scope="row">{row}</th>
					{options.map(column=><td key={column}><label><input type="radio" aria-label={row+" · "+choiceLabel(q,column,lang)}
						name={q.id+"."+i} required={required} value={column} defaultChecked={values[i]===column} /></label></td>)}
				</tr>)}</tbody>
			</table>
		</div>}
		{q.type==="stars" && rows.map((row,i)=><fieldset key={i} className="rating">
			<legend className={row ? undefined : "visually-hidden"}>{row || label}</legend>
			{options.map(value=><label key={value}><input type="radio" name={q.id+"."+i} value={value}
				aria-label={value+" / 5"} required={required} defaultChecked={values[i]===value} /><span aria-hidden="true">★</span></label>)}
		</fieldset>)}
		{q.type==="scale" && <div className="scale">
			<div>{options.map(value=><label key={value}>
				<input type="radio" name={q.id} value={value} required={required} defaultChecked={values.includes(value)} /><span>{value}</span>
			</label>)}</div>
			<div className="meta"><span>{display.options[0]}</span><span>{display.options[1]}</span></div>
		</div>}
		{(q.type==="single" || q.type==="multiple") && options.map(value=><label key={value} className="choice" hidden={hidden.has(value)}>
			<input type={q.type==="single" ? "radio" : "checkbox"} name={q.id} value={value}
				disabled={hidden.has(value)} required={q.type==="single" && required} defaultChecked={values.includes(value)} />{choiceLabel(q,value,lang)}
		</label>)}
		{q.other && <div className="write-in">
			<label className="choice"><input type={q.type==="single" ? "radio" : "checkbox"} name={q.id}
				value={otherKey} defaultChecked={!!custom.length} required={q.type==="single" && required} />{t("expert.other")}</label>
			{q.type==="single" ? <input name={q.id+".other"} maxLength={160} aria-label={t("expert.custom")}
				placeholder={t("expert.custom")} defaultValue={custom[0]} /> :
				<textarea name={q.id+".other"} rows={2} maxLength={804} aria-label={t("expert.custom")}
					placeholder={t("expert.custom_many")} defaultValue={custom.join("\n")} />}
		</div>}
	</fieldset>;
}

export function Criteria({settings,lang}:{settings:Settings;lang:Lang}) {
	if (!settings.open && !settings.criteria) return null;
	const text = settings.criteria || defaultCriteria(lang);
	const translated = settings.translatedCriteria?.to===lang ? settings.translatedCriteria.text : undefined;
	const lines = criteriaLines(text,lang,translated);
	return <section className="expert-criteria">
		<h2>{translate(lang,"expert.who")}</h2>
		{lines.some(line=>line.key) ? <ul>
			{lines.map(({key,copy},i)=>copy && <li key={i} className={key==="review" ? "criterion-review" : undefined}>
				{key && key!=="review" && <img src={"/providers/"+key+".svg"} width="16" height="16" alt="" />}
				<span>{copy}</span>
			</li>)}
		</ul> : <p className="expert-lines">{translated ?? text}</p>}
	</section>;
}

export function AnswerFields({settings,answers,lang}:{settings:Settings;answers:Answers;lang:Lang}) {
	const visible = new Set<string>();
	return <div className="answer-fields">
		{settings.questions.map(q=>{
			const active = isShown(q,answers,visible);
			if (active) visible.add(q.id);
			return <AnswerField key={q.id} q={q} active={active} hidden={hiddenChoices(q,answers,visible)} values={answers[q.id] ?? []} lang={lang} />;
		})}
	</div>;
}

export function TranslationSwitch({lang}:{lang:Lang}) {
	return <OriginalSwitch from={lang==="en" ? "fr" : "en"} provenance="automatic" />;
}
