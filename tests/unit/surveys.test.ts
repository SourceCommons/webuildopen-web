import {expect,it} from "vitest";
import {csv} from "~/lib/domain/surveys";
import {initialQuestion} from "~/lib/domain/experts";
import {surveyTable} from "~/lib/views/survey";

it("quotes multiline cells, escapes quotes and neutralises spreadsheet formulas",()=>{
	expect(csv([[" =1+2","@user","中文"],["a,b",'one "word"',"a\nb"]]))
		.toBe("\uFEFF\"' =1+2\",\"'@user\",\"中文\"\r\n\"a,b\",\"one \"\"word\"\"\",\"a\nb\"\r\n");
});

it("uses localised matrix labels without merging renamed questions or translating write-ins",()=>{
	const matrix={...initialQuestion,label:"Service",type:"matrix" as const,rows:["Accès","Aide"],options:["Oui","Non"],
		translated:{to:"en" as const,label:"Service",hint:"",rows:["Access","Help"],options:["Yes","No"]}};
	const next={...initialQuestion,label:"Suggestion",type:"multiple" as const,options:["Site"],other:true};
	expect(surveyTable([
		{questions:[matrix],answers:{[matrix.id]:["Oui","Non"]}},
		{questions:[next],answers:{[next.id]:["~other:Atelier"]}},
	],"en")).toEqual({head:["Service · Access","Service · Help","Suggestion"],body:[["Yes","No",""],["","","Atelier"]]});
});
