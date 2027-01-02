import type { Answers, ExpertPage, Question, Settings, Submission } from "../domain/experts";
import { isWriteIn, otherKey } from "../domain/expert-logic";
import { guessLang } from "../domain/text";
import type { Lang } from "../domain/types";
import { demoTranslator } from "./demo";
import type { TranslationEngine } from "./jobs";

export const opposite = (lang: Lang): Lang => lang === "fr" ? "en" : "fr";

/** The offline demo only translates known examples. */
export const demoExpertEngine: TranslationEngine = async ({fields,from,to}) => {
	const translated: Record<string,string> = {};
	for (const [key,source] of Object.entries(fields)) {
		const value = await demoTranslator.translate(source,from,to);
		translated[key] = value?.text ?? source;
	}
	return translated;
};

/** Never send identity fields, invitees, or branching rules to the model. */
async function translate(engine: TranslationEngine | undefined, from: Lang, texts: string[]) {
	const unique = [...new Set(texts.filter(text => text && /\p{L}/u.test(text)))];
	const result = new Map<string,string>();
	const output = {
		copy:(text:string) => result.get(text) ?? text,
		complete:(words:string[]) => words.every(w=>!/[\p{L}]/u.test(w) || result.has(w)),
	};
	if (!engine || !unique.length) return output;
	const batches: string[][] = [];
	let batch:string[] = [];
	let length = 0;
	for (const text of unique) {
		if (batch.length && (batch.length >= 24 || length + text.length > 4200)) {
			batches.push(batch);
			batch = [];
			length = 0;
		}
		batch.push(text);
		length += text.length;
	}
	batches.push(batch);
	async function run() {
		for (let parts = batches.shift(); parts; parts = batches.shift()) {
			const fields = Object.fromEntries(parts.map((value,i) => ["part"+i,value]));
			const response = await engine!({ kind:"expert", target:"form", sourceAt:"", fields, from, to:opposite(from) }).catch(()=>null);
			parts.forEach((source,i) => {
				const text = response?.["part"+i]?.trim();
				if (text) result.set(source,text);
			});
		}
	}
	await Promise.all([run(),run(),run()]);
	return output;
}

/** A short text in the other language of the site, or nothing when it could not be translated. */
export async function translateText(engine:TranslationEngine | undefined, from:Lang, text:string) {
	const { copy,complete } = await translate(engine,from,[text]);
	return text && complete([text]) && copy(text)!==text ? { to:opposite(from),text:copy(text) } : null;
}

const wording = (q:Question) => [q.label,q.hint ?? "",...q.options,...q.rows];
const unchanged = (q:Question,p:Question) => q.label===p.label && q.hint===p.hint &&
	JSON.stringify(q.rows)===JSON.stringify(p.rows) && JSON.stringify(q.options)===JSON.stringify(p.options);

/** On save prepare the other language. On older forms fill only what a reader needs. */
export async function translateForm(engine:TranslationEngine | undefined, form:Settings, fallback:Lang, previous?:Settings, reader?:Lang):Promise<Settings> {
	const lines = form.criteria.split(/\r?\n/);
	const proofs=form.proofs?.map(p=>{
		if (p.kind!=="custom") return p;
		const old=previous?.proofs?.find(v=>v.kind==="custom" && v.text===p.text);
		return {...p,translated:p.translated ?? (old?.kind==="custom" ? old.translated : undefined)};
	});
	const custom=[...lines,...(proofs ?? []).flatMap(p=>p.kind==="custom" ? [p.text] : [])];
	const language = form.language ?? guessLang([...custom,...form.questions.flatMap(wording)].join(" ")) ?? fallback;
	const to = opposite(language);
	if (reader === language) return form;
	const questions = form.questions.map(q => {
		const old = previous?.questions.find(p=>p.id===q.id);
		const reuse = old && unchanged(q,old) ? old.translated : undefined;
		return { ...q, translated:q.translated ?? (reuse?.to===to ? reuse : undefined) };
	});
	let criteria = form.translatedCriteria ?? (previous?.criteria===form.criteria ? previous.translatedCriteria : undefined);
	if (criteria?.to!==to) criteria=undefined;
	const missing = questions.filter(q=>!q.translated);
	const input = missing.flatMap(wording);
	if (!criteria && form.criteria) input.unshift(...lines);
	for (const p of proofs ?? []) if (p.kind==="custom" && p.translated?.to!==to) input.push(p.text);
	if (!input.some(Boolean)) return { ...form, language, questions, proofs, translatedCriteria:criteria };
	const { copy,complete } = await translate(engine,language,input);
	for (const p of proofs ?? []) if (p.kind==="custom" && complete([p.text])) p.translated={to,text:copy(p.text)};
	if (!criteria && form.criteria && complete(lines)) {
		const translated = lines.map(line=>copy(line).replace(/[\r\n]+/g," "));
		criteria = {to,text:translated.join("\n")};
	}
	for (const q of missing) {
		if (complete(wording(q)) && wording(q).some(text=>/\p{L}/u.test(text))) {
			q.translated = {to,label:copy(q.label),hint:copy(q.hint ?? ""),rows:q.rows.map(copy),options:q.options.map(copy)};
		}
	}
	return { ...form, language, questions, proofs, translatedCriteria:criteria };
}

export async function translateReplies(engine:TranslationEngine | undefined, questions:Question[], answers:Answers, fallback:Lang, reader?:Lang) {
	const replies: NonNullable<Submission["replies"]> = {};
	const groups = new Map<string, {from: Lang; rows: {id:string; values:string[]}[]}>();
	for (const q of questions) {
		if (q.reply || !answers[q.id] || q.format==="number" || q.format==="date") continue;
		const values = answers[q.id]!.map(v=>q.type==="text" ? v : isWriteIn(q,v) ? v.slice(otherKey.length) : "");
		if (!values.some(Boolean)) continue;
		const from = guessLang(values.join(" ")) ?? fallback;
		if (from===reader) continue;
		// Do not mix a team's private answer into a public translation request.
		const key = from + (q.team ? "team" : q.show ? "public" : "private");
		const group = groups.get(key) ?? {from,rows:[]};
		group.rows.push({id:q.id,values});
		groups.set(key,group);
	}
	for (const {from,rows} of groups.values()) {
		const { copy,complete } = await translate(engine,from,rows.flatMap(r=>r.values));
		for (const {id,values} of rows) {
			if (complete(values) && values.some(v=>copy(v)!==v)) replies[id] = {to:opposite(from),values:values.map(copy)};
		}
	}
	return replies;
}

const matching = (q:Question, p:Question) => p.id===q.id && unchanged(q,p);

/** Old published opinions may use different wording from the current form. */
export async function translateExpertPage(engine:TranslationEngine | undefined, page:ExpertPage, lang:Lang, fallback:Lang, view:string) {
	if (!engine || view==="questionnaire") return page;
	const needsForm = ["write","stats","results"].includes(view);
	const opinions = page.opinions.map(o=>({...o}));
	const shown = view==="review" || view==="cards" ? opinions : opinions.filter(o=>o.id===view);
	const source = page.settings.language ?? guessLang(page.settings.questions.flatMap(wording).join(" ")) ?? fallback;
	const selected = shown.flatMap(o=>o.questions.filter(q=>view!=="cards" || q.card));
	const old = selected.filter((q,i)=>!q.translated && selected.findIndex(p=>matching(q,p))===i &&
		!page.settings.questions.some(p=>matching(q,p) && (needsForm || p.translated)));
	const settings = needsForm ? await translateForm(engine,page.settings,source,undefined,lang) : page.settings;
	const labels = old.length ? (await translateForm(engine,{ ...page.settings,criteria:"",questions:old },source,undefined,lang)).questions : [];
	const localized = [...labels,...settings.questions];
	for (const o of shown) {
		const replies = await translateReplies(engine,o.questions.filter(q=>view!=="cards" || q.card),o.answers,source,lang);
		o.questions = o.questions.map(q=>({ ...q,translated:q.translated ?? localized.find(p=>matching(q,p))?.translated,reply:q.reply ?? replies[q.id] }));
	}
	return { ...page, settings, opinions };
}
