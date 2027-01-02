import { expect, it } from "vitest";
import { initialQuestion, readAnswers, validateAnswers, type Question } from "~/lib/domain/experts";

it("keeps matrix rows, ratings and ranks aligned, including an optional zero", () => {
	const questions: Question[] = [
		{ ...initialQuestion, type:"matrix", rows:["A","B"], options:["Yes","No"] },
		{ ...initialQuestion, id:crypto.randomUUID(), type:"stars", rows:["A","B"] },
		{ ...initialQuestion, id:crypto.randomUUID(), type:"rank", options:["A","B"] },
		{ ...initialQuestion, id:crypto.randomUUID(), type:"scale", required:false, options:["No","Yes"] },
		{ ...initialQuestion, id:crypto.randomUUID(), type:"multiple", options:["A","B","C"] },
		{ ...initialQuestion, id:crypto.randomUUID(), type:"single", options:["A","B"] },
	];
	const values = [["No","Yes"],["5","1"],["2","1"],["0"],["A","C"],["B"]];
	const form = new FormData();
	questions.forEach((q,i) => values[i]!.forEach((value,j) => form.append(i < 3 ? q.id + "." + j : q.id, value)));
	const answers = readAnswers(form, questions);
	expect(Object.values(answers)).toEqual(values);
	validateAnswers(questions, answers);
	for (const [i,invalid] of [["Yes"],["0","1"],["1","1"],["11"],["A","A"],["A","B"]].entries()) {
		expect(() => validateAnswers(questions,{ ...answers, [questions[i]!.id]: invalid })).toThrow("expert.answer_error");
	}
});
