import { z } from "zod";
import { answerSchema, initialQuestion, initialSettings, question, settings, type Answers, type Settings } from "./experts";

export const initialSurvey:Settings={...initialSettings,questions:[{...initialQuestion,show:false,card:false}]};
export const responseRow=z.object({questions:z.array(question),answers:answerSchema});
export type ResponseRow=z.infer<typeof responseRow>;
export const surveyPage=z.object({
	manager:z.boolean(),open:z.boolean(),publish:z.boolean(),exists:z.boolean(),answered:z.boolean(),
	config:settings.nullish(),rows:z.array(responseRow).optional(),
});
export type SurveyPage=z.infer<typeof surveyPage>;
export type SurveyView="status"|"answer"|"edit"|"public"|"full";
export interface Surveys {
	read(work:string,mode:SurveyView):Promise<SurveyPage>;
	save(work:string,config:Settings):Promise<void>;
	answer(work:string,version:string,answers:Answers):Promise<void>;
}

/** Protect spreadsheet readers from formulas, including after leading whitespace. */
function cell(value:string) {
	const safe=/^[\s\p{Cc}]*[=+@\-＝＋－＠]|^[\t\r\n]/u.test(value) ? "'"+value : value;
	return '"'+safe.replaceAll('"','""')+'"';
}
export function csv(rows:string[][]) {
	return "\uFEFF"+rows.map(row=>row.map(cell).join(",")).join("\r\n")+"\r\n";
}
