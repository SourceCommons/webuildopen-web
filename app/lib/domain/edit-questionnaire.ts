import {dependsOn, operators, type Rule} from "./expert-logic";
import {choices,initialQuestion,type Settings} from "./experts";
import {DomainError} from "./errors";

/** Apply one edit to the unsaved form, including in browsers without scripts. */
export function editQuestionnaire(editor:Settings,command:string,survey=false) {
	const [change,position,detail]=command.split(":");
	const i=Number(position);
	const list=editor.questions;
	const people=editor.targets.people ?? [];
	if (!survey && change==="invite" && people.length<50) people.push({network:"site",identifier:""});
	else if (!survey && change==="forget" && people[i]) people.splice(i,1);
	else if (!survey && change==="add-proof" && editor.proofs && editor.proofs.length<16)
		editor.proofs.push({kind:"custom",icon:"hat",text:""});
	else if (!survey && change==="remove-proof" && editor.proofs) {
		const target=editor.proofs.filter(p=>p.kind==="custom")[i];
		editor.proofs=editor.proofs.filter(p=>p!==target);
	}
	else if (change==="append" && list.length<24)
		list.push({...initialQuestion,id:crypto.randomUUID(),card:false,show:!survey,stats:!survey});
	else if (change === "duplicate" && list[i] && list.length<24) {
		list.splice(i+1,0,{...list[i],id:crypto.randomUUID()});
	} else if (change === "remove" && list[i] && list.length > 1) {
		if (list.some(q=>dependsOn(q,list[i]))) throw new DomainError("expert.rule_error");
		list.splice(i,1);
	} else if ((change === "up" || change === "down") && list[i]) {
		const first = change === "up" ? i-1 : i;
		if (!list[first] || !list[first+1] || dependsOn(list[first+1],list[first])) throw new DomainError("expert.rule_error");
		list.splice(first,2,list[first+1]!,list[first]!);
	} else if ((change === "rule" || change === "filter") && list[i] && list[i-1]) {
		const parent = list[i-1]!;
		const rules:Rule[] = list[i].rules ?? [];
		const choice = change==="filter" ? list[i].options.findLast(v=>!rules.some(r=>r.choice===v)) : undefined;
		if (change==="filter" && !choice || change==="rule" && rules.filter(r=>!r.choice).length>=6)
			throw new DomainError("expert.rule_error");
		const op = operators(parent)[0]!;
		rules.push({choice,source:parent.id,op,value:op==="is" ? choices(parent)[0] ?? "" : ""});
		list[i].rules=rules;
	} else if (change === "unrule" && list[i]?.rules) list[i]!.rules!.splice(Number(detail),1);
	else throw new DomainError("error.choice");
}
