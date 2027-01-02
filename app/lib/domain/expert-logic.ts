import { z } from "zod";
import type { Answers, Question } from "./experts";
import { DomainError } from "./errors";

export const otherKey = "~other:";
export const formats = ["long","short","number","date"] as const;
export const operations = ["is","not","other","contains","above","below","answered","empty"] as const;
export const ruleSchema = z.object({ choice:z.string().min(1).max(120).optional(), source:z.uuid(), op:z.enum(operations), value:z.string().max(160) });
export type Rule = z.infer<typeof ruleSchema>;

export function operators(q: Question): Rule["op"][] {
	const result: Rule["op"][] = [];
	if (["single","multiple","scale","stars","matrix"].includes(q.type) || q.format === "number") result.push("is","not");
	if (q.other) result.push("other");
	if (q.type === "text" && (!q.format || ["long","short"].includes(q.format))) result.push("contains");
	if (q.type === "scale" || q.type === "stars" || q.format === "number") result.push("above","below");
	return [...result,"answered","empty"];
}

export function isWriteIn(q: Question, value:string) {
	return !!q.other && value.startsWith(otherKey);
}

export function dependsOn(child:Question | undefined, parent:Question | undefined) {
	return !!child?.rules?.some(rule=>rule.source===parent?.id);
}

function matches(rule: Rule, values: string[]) {
	const filled = values.filter(Boolean);
	switch (rule.op) {
		case "answered": return filled.length > 0;
		case "empty": return !filled.length;
		case "other": return filled.some(v => v.startsWith(otherKey));
		case "is": return filled.includes(rule.value);
		case "not": return !!filled.length && !filled.includes(rule.value);
		case "contains": return filled.some(v => v.toLowerCase().includes(rule.value.toLowerCase()));
		case "above": return filled.some(v => Number(v) > Number(rule.value));
		case "below": return filled.some(v => Number(v) < Number(rule.value));
	}
}

/** Only an earlier, visible question can activate another question, even for "empty". */
export function isShown(q: Question, answers: Answers, visible: Set<string>) {
	const rules = q.rules?.filter(r=>!r.choice);
	if (!rules?.length) return true;
	const test = (r:Rule) => visible.has(r.source) && matches(r, answers[r.source] ?? []);
	return q.any ? rules.some(test) : rules.every(test);
}

export function hiddenChoices(q:Question,answers:Answers,visible:Set<string>) {
	const hidden = new Set<string>();
	for (const r of q.rules ?? []) {
		if (r.choice && (!visible.has(r.source) || !matches(r,answers[r.source] ?? []))) hidden.add(r.choice);
	}
	return hidden;
}

export function validateLogic(questions: Question[], choices: (q:Question)=>string[]) {
	const earlier = new Map<string,Question>();
	for (const q of questions) {
		const max = q.options.length + (q.other ? 5 : 0);
		if ((q.min ?? 0) > (q.max ?? max) || (q.max ?? 0) > max ||
			(q.other && q.options.some(v => v.startsWith(otherKey)))) throw new DomainError("expert.question_error");
		const guarded = q.rules?.flatMap(r=>r.choice ? [r.choice] : []) ?? [];
		if ((q.rules?.length ?? 0)-guarded.length>6 || new Set(guarded).size!==guarded.length ||
			guarded.some(v=>!["single","multiple"].includes(q.type) || !q.options.includes(v)))
			throw new DomainError("expert.rule_error");
		if (guarded.length && max-guarded.length<(q.min ?? 1)) throw new DomainError("expert.choice_error");
		for (const rule of q.rules ?? []) {
			const parent = earlier.get(rule.source);
			if (!parent || !operators(parent).includes(rule.op)) throw new DomainError("expert.rule_error");
			if (["answered","empty","other"].includes(rule.op)) continue;
			if (!rule.value || (parent.format === "number" ? !isNumber(rule.value) :
				rule.op !== "contains" && !choices(parent).includes(rule.value))) throw new DomainError("expert.rule_error");
		}
		earlier.set(q.id,q);
	}
}

function isNumber(value: string) {
	return /^-?\d{1,15}(?:\.\d{1,10})?$/.test(value);
}
export function validText(q: Question, value: string) {
	if (q.format === "number") return isNumber(value);
	if (q.format === "date") {
		const date = new Date(value);
		return /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(+date) && date.toISOString().startsWith(value);
	}
	return value.length <= (q.format === "short" ? 240 : 4000);
}

export function readRules(form: FormData, i:number): Rule[] | undefined {
	const sources = form.getAll("source"+i);
	const ops = form.getAll("op"+i);
	const targets = form.getAll("target"+i);
	const values = form.getAll("match"+i);
	if (!sources.length) return;
	return sources.map((source,j) => ({
		choice:String(targets[j] ?? "") || undefined, source:String(source), op:String(ops[j]) as Rule["op"],
		value:["other","answered","empty"].includes(String(ops[j])) ? "" : String(values[j] ?? "").trim(),
	}));
}
