import { expect, it } from "vitest";
import { choices, initialQuestion, initialSettings, readAnswers, validateAnswers, type Question } from "~/lib/domain/experts";
import { validateLogic, otherKey } from "~/lib/domain/expert-logic";
import { translateExpertPage, translateForm, translateReplies } from "~/lib/translator/experts";
import { createWorkersAiEngine } from "~/lib/translator/workers-ai";
import type { TranslationEngine } from "~/lib/translator/jobs";

const choice:Question = { ...initialQuestion, label:"Choose", type:"multiple", options:["Yes","No"], other:true };
const follow:Question = { ...initialQuestion, label:"Why?",id:crypto.randomUUID(), rules:[{source:choice.id,op:"is",value:"Yes"}] };
const next:Question = { ...initialQuestion,label:"Name",id:crypto.randomUUID(),rules:[{source:follow.id,op:"empty",value:""}] };

it("checks earlier references, skips an inactive chain and rejects stale submissions",()=>{
	const questions = [choice,follow,next];
	validateLogic(questions,choices);
	expect(()=>validateLogic([follow,choice],choices)).toThrow("expert.rule_error");
	expect(()=>validateLogic([{...choice,options:["Later","Never"]},follow],choices)).toThrow("expert.rule_error");
	const form = new FormData();
	form.set(choice.id,"No");
	form.set(follow.id,"Hidden");
	form.set(next.id,"Hidden too");
	const read = readAnswers(form,questions);
	expect(read).toEqual({[choice.id]:["No"]});
	validateAnswers(questions,read);
	expect(()=>validateAnswers(questions,{...read,[next.id]:["Forbidden"]})).toThrow("expert.answer_error");
	form.set(choice.id,"Yes");
	expect(readAnswers(form,questions)[follow.id]).toEqual(["Hidden"]);
	expect(()=>validateAnswers(questions,{[choice.id]:["Yes"]})).toThrow("expert.answer_error");
});

it("keeps zero, supports any/all, and never treats free input as a predefined choice",()=>{
	const scale:Question = {...initialQuestion,id:crypto.randomUUID(),type:"scale",options:["Low","High"]};
	const q:Question={...follow,rules:[{source:scale.id,op:"below",value:"4"},{source:choice.id,op:"other",value:""}]};
	const form=new FormData();
	form.append(choice.id,"Yes");
	form.append(choice.id,otherKey);
	form.set(choice.id+".other","Other source\nOne more");
	form.set(scale.id,"0");
	form.set(q.id,"Visible");
	const result=readAnswers(form,[choice,scale,q]);
	expect(result[choice.id]).toEqual(["Yes",otherKey+"Other source",otherKey+"One more"]);
	validateAnswers([choice,scale,q],result);
	expect(()=>validateAnswers([{...choice,max:2},scale,q],result)).toThrow("expert.answer_error");
	form.set(scale.id,"8");
	expect(readAnswers(form,[choice,scale,q])[q.id]).toBeUndefined();
	expect(readAnswers(form,[choice,scale,{...q,any:true}])[q.id]).toEqual(["Visible"]);
	for (const invalid of ["","yes","Same\nsame","x".repeat(161)]) {
		form.set(choice.id+".other",invalid);
		expect(()=>validateAnswers([choice],readAnswers(form,[choice]))).toThrow("expert.other_error");
	}
});

it("translates fields and answers independently of identity and without changing choices",async()=>{
	const calls:string[]=[];
	const engine:TranslationEngine = async job=>{
		calls.push(JSON.stringify(job.fields));
		return Object.fromEntries(Object.entries(job.fields).map(([key,v])=>[key,job.to+" "+v]));
	};
	const original={...initialSettings,language:"en" as const,criteria:"Experts",targets:{...initialSettings.targets,email:"private@example.org"},
		questions:[{...choice,hint:"Several choices"},{...follow,type:"matrix" as const,options:["Left","Right"],rows:["Row"]}]};
	const stored=await translateForm(engine,original,"fr");
	expect(stored.questions[0]?.translated).toMatchObject({to:"fr",label:"fr Choose",options:["fr Yes","fr No"],hint:"fr Several choices"});
	expect(stored.questions[1]?.translated?.rows).toEqual(["fr Row"]);
	expect(stored.translatedCriteria?.text).toBe("fr Experts");
	expect(stored.questions[0]?.options).toEqual(choice.options);
	await translateForm(engine,original,"fr",stored);
	expect(calls).toHaveLength(1);
	const replies=await translateReplies(engine,[choice,follow],{[choice.id]:["Yes",otherKey+"Cartes"],[follow.id]:["Je compare les archives."]},"en");
	expect(replies[choice.id]?.values).toEqual(["","en Cartes"]);
	expect(replies[follow.id]).toMatchObject({to:"en",values:["en Je compare les archives."]});
	expect(calls.join(" ")).not.toContain("private@example.org");
	const old=await translateExpertPage(engine,{settings:original,identity:initialSettings.targets,opinions:[],totals:[],allowed:true},"fr","en","write");
	expect(old.settings.translatedCriteria?.text).toBe("fr Experts");
});

it("uses the production translation protocol, preserving originals on model failure",async()=>{
	const engine=createWorkersAiEngine({async run(_,input){
		const messages=input.messages as {content:string}[];
		return {response:messages[1]!.content.replace("Choose","Choisissez").replace("Yes","Oui").replace("No","Non")};
	}});
	const original={...initialSettings,questions:[choice]};
	const translated=await translateForm(engine,original,"en");
	expect(translated.questions[0]?.translated?.options).toEqual(["Oui","Non"]);
	const failed=await translateForm(async()=>null,{...original,questions:[{...choice,label:"Changed"}]},"en",translated);
	expect(failed.questions[0]?.translated).toBeUndefined();
	expect(failed.questions[0]?.label).toBe("Changed");
});

it("keeps at least the minimum available and removes hidden choices before evaluating later rules",()=>{
	const q: Question = {...choice,id:crypto.randomUUID(),other:false,rules:[{choice:"No",source:choice.id,op:"is",value:"Yes"}]};
	const questions = [choice,q];
	validateLogic(questions,choices);
	expect(()=>validateLogic([choice,{...q,min:2}],choices)).toThrow("expert.choice_error");
	const form = new FormData();
	form.set(choice.id,"No");
	form.append(q.id,"Yes");
	form.append(q.id,"No");
	expect(readAnswers(form,questions)[q.id]).toEqual(["Yes"]);
	expect(()=>validateAnswers(questions,{[choice.id]:["No"],[q.id]:["No"]})).toThrow("expert.answer_error");
	form.set(choice.id,"Yes");
	expect(readAnswers(form,questions)[q.id]).toEqual(["Yes","No"]);
});

it("retries missing translations instead of marking a partial question as translated",async()=>{
	const original={...initialSettings,language:"en" as const,questions:[choice]};
	const partial=await translateForm(async()=>({part0:"Choisissez"}),original,"en");
	expect(partial.questions[0]?.translated).toBeUndefined();
	const retried=await translateForm(async()=>({part0:"Choisissez",part1:"Oui",part2:"Non"}),partial,"en",undefined,"fr");
	expect(retried.questions[0]?.translated?.options).toEqual(["Oui","Non"]);
});

it("localizes a legacy opinion and its previous wording without modifying the saved snapshot",async()=>{
	const legacy={...initialQuestion,label:"Why do you use this data?"};
	const opinion={id:crypto.randomUUID(),name:"Atlas",organization:"",proof:"",verified:false,photo:false,state:"published" as const,
		questions:[legacy],answers:{[legacy.id]:["I use the maps."]}};
	const page={settings:{...initialSettings,questions:[{...legacy,label:"What do you use?"}]},
		identity:initialSettings.targets,opinions:[opinion],totals:[],allowed:true};
	const engine:TranslationEngine=async job=>Object.fromEntries(Object.entries(job.fields).map(([k,v])=>[k,job.to+" "+v]));
	const old=await translateExpertPage(engine,page,"fr","en","cards");
	expect(old.opinions[0]?.questions[0]).toMatchObject({translated:{label:"fr Why do you use this data?"},reply:{values:["fr I use the maps."]}});
	expect(opinion.questions[0]?.translated).toBeUndefined();
	expect(opinion.questions[0]?.reply).toBeUndefined();
});
