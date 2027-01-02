import { describe, expect, it } from "vitest";
import { type TranslationJob, translateWaiting } from "~/lib/translator/jobs";
import { createWorkersAiEngine, readAnswer } from "~/lib/translator/workers-ai";

const job: TranslationJob = {
	kind: "item", target: "1", from: "fr", to: "en", sourceAt: "2026-12-29T00:00:00Z",
	fields: { title: "Vieux papiers", summary: "Lire [[GEDCOM]] sur https://example.org/a.", body: "" },
};
const good = "<title-x1>Old papers</title-x1>\n<summary-x1>Read [[GEDCOM]] at https://example.org/a.</summary-x1>";
const expected = { title: "Old papers", summary: "Read [[GEDCOM]] at https://example.org/a.", body: "" };

describe("reading a translation", () => {
	it("accepts both shapes of answer", () => {
		expect(readAnswer(job, { response: good }, "x1")).toEqual(expected);
		expect(readAnswer(job, { choices: [{ message: { content: `Sure!\n${good}` } }] }, "x1")).toEqual(expected);
	});

	it("refuses an answer with a missing field, a lost link or a lost name", () => {
		for (const answer of [
			null, {}, { response: "Old papers" }, { response: "<title-x1>Old papers</title-x1>" },
			{ response: good.replace("https://example.org/a", "https://evil.example") },
			{ response: good.replace("[[GEDCOM]]", "GEDCOM") },
		]) expect(readAnswer(job, answer, "x1")).toBeNull();
	});

	it("refuses a text that became much longer or shorter", () => {
		const long = { ...job, fields: { text: "Une phrase assez longue pour être mesurée sans se tromper." } };
		expect(readAnswer(long, { response: "<text-x1>Short.</text-x1>" }, "x1")).toBeNull();
		expect(readAnswer(long, { response: `<text-x1>${"word ".repeat(80)}</text-x1>` }, "x1")).toBeNull();
	});

	it("follows the quotes of each language, and the density of Chinese", () => {
		const quoted = { ...job, fields: { text: 'See "https://example.org/data" for the whole list.' } };
		const french = "Voir « https://example.org/data » pour la liste complète.";
		expect(readAnswer(quoted, { response: `<text-x1>${french}</text-x1>` }, "x1")).toEqual({ text: french });
		const chinese: TranslationJob = { ...job, from: "zh", fields: { text: "人人生而自由在尊严和权利上一律平等他们赋有理性和良心并应以兄弟关系的精神相对待人人平等" } };
		expect(readAnswer(chinese, { response: `<text-x1>${"All human beings are born free. ".repeat(6)}</text-x1>` }, "x1")).not.toBeNull();
	});

	it("keeps expanded translations whole and refuses missing tasks", () => {
		const title = "long name ".repeat(12).trim();
		expect(readAnswer({ ...job, fields: { title: "Un nom" } }, { response: `<title-x1>${title}</title-x1>` }, "x1")?.title).toBe(title);
		expect(readAnswer({ ...job, fields: { todo: "Lire\nPublier" } }, { response: "<todo-x1>Read</todo-x1>" }, "x1")).toBeNull();
	});
});

describe("translating after the page is sent", () => {
	it("asks for each waiting text, saves it, then stops", async () => {
		const waiting = [job, { ...job, target: "2" }];
		const saved: string[] = [];
		const queue = {
			claim: async () => waiting.shift() ?? null,
			save: async (one: TranslationJob) => void saved.push(one.target),
		};
		const seen: unknown[] = [];
		const engine = createWorkersAiEngine({
			run: async (_model, input) => {
				seen.push(input);
				const mark = /<title-(\w+)>/.exec(JSON.stringify(input))?.[1] ?? "";
				return { response: good.replaceAll("x1", mark) };
			},
		});
		await translateWaiting(queue, engine);
		expect(saved).toEqual(["1", "2"]);
		expect(JSON.stringify(seen[0])).toContain("from French to English");
	});

	it("gives up quietly when the service fails", async () => {
		let asked = 0;
		const queue = { claim: async () => (asked++, job), save: async () => expect.unreachable() };
		await translateWaiting(queue, createWorkersAiEngine({ run: async () => { throw new Error("3040: out of capacity"); } }));
		expect(asked).toBe(1);
	});
});
