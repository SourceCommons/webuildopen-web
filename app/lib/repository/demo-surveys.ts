import {DomainError} from "../domain/errors";
import {firstId,validateAnswers} from "../domain/experts";
import type {Surveys} from "../domain/surveys";
import type {Session} from "../session/session";

export function demoSurveys(session:Session,rights:(id:string)=>Promise<{manager:boolean;closed:boolean}>):Surveys {
	return {
		async read(id,mode) {
			const {manager,closed}=await rights(id);
			const entry=session.demo.surveys?.[id];
			const config=entry?.config;
			const responses=entry?.responses ?? [];
			const status={manager,exists:!!config,open:!!config?.open && !closed,publish:!!config?.publish,
				answered:responses.some(r=>r.by===session.demo.user)};
			if (mode==="status") return status;
			if (!manager && (mode==="full" || mode==="edit")) throw new DomainError("error.edit.not_yours");
			if (mode==="edit" || mode==="answer" && status.open) return {...status,config};
			if (mode==="full" || mode==="public" && status.publish) {
				const rows=responses.flatMap(r=>{
					const questions=r.questions.filter(q=>{
						const now=config?.questions.find(c=>c.id===q.id);
						return r.answers[q.id] && (mode==="full" || q.show && !q.team && now?.show && !now.team);
					}).map(({rules:_rules,any:_any,reply:_reply,...q})=>q);
					return questions.length ? [{questions,answers:Object.fromEntries(questions.map(q=>[q.id,r.answers[q.id]!]))}] : [];
				});
				return {...status,rows};
			}
			throw new DomainError("expert.restricted");
		},
		async save(id,config) {
			const {manager,closed}=await rights(id);
			if (!manager || closed) throw new DomainError("error.edit.not_yours");
			const previous=session.demo.surveys?.[id];
			if (config.version!==(previous?.config.version ?? firstId)) throw new DomainError("expert.changed");
			await session.setDemo({...session.demo,surveys:{...session.demo.surveys,[id]:{
				config:{...config,version:crypto.randomUUID()},responses:previous?.responses ?? [],
			}}});
		},
		async answer(id,version,answers) {
			const {closed}=await rights(id);
			const entry=session.demo.surveys?.[id];
			const by=session.demo.user;
			if (!entry?.config.open || closed || !by) throw new DomainError("expert.restricted");
			if (entry.config.version!==version) throw new DomainError("expert.changed");
			if (entry.responses.some(r=>r.by===by)) throw new DomainError("expert.answered");
			const questions=entry.config.questions;
			validateAnswers(questions,answers);
			await session.setDemo({...session.demo,surveys:{...session.demo.surveys,[id]:{
				config:entry.config,responses:[...entry.responses,{by,questions,answers}],
			}}});
		},
	};
}
