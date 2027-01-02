import {data} from "react-router";
import {choiceLabel,rowLabels,wording} from "~/components/expert-fields";
import {DomainError} from "../domain/errors";
import {isWriteIn,otherKey} from "../domain/expert-logic";
import type {ResponseRow,SurveyView} from "../domain/surveys";
import type {Lang} from "../domain/types";
import type {Repository} from "../repository/types";

export async function readSurvey(repository:Repository,id:string,mode:SurveyView) {
	try {
		return await repository.surveys.read(id,mode);
	} catch(error) {
		if (!(error instanceof DomainError)) throw error;
		throw data(null,{status:error.key==="error.edit.not_yours" ? 403 : 404});
	}
}

/** Use the version that each person saw, including old row labels and choices. */
export function surveyTable(rows:ResponseRow[],lang:Lang) {
	const columns=new Map<string,string>();
	const body=rows.map(({questions,answers})=>{
		const cells=new Map<string,string>();
		for (const q of questions) {
			const label=wording(q,lang).label;
			const values=(answers[q.id] ?? []).map(value=>isWriteIn(q,value)
				? value.slice(otherKey.length) : choiceLabel(q,value,lang));
			const labels=rowLabels(q,lang);
			const set=(name:string,value:string,row:number)=>{
				const key=JSON.stringify([q.id,q.type,name,row]);
				columns.set(key,name);
				cells.set(key,value);
			};
			if (labels.length) labels.forEach((name,i)=>set(name ? label+" · "+name : label,values[i] ?? "",i));
			else set(label,values.join("\n"),0);
		}
		return cells;
	});
	const keys=[...columns.keys()];
	return {head:[...columns.values()],body:body.map(cells=>keys.map(k=>cells.get(k) ?? ""))};
}
