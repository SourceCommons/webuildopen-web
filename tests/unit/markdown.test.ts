import { describe, expect, it } from "vitest";
import { markdownText, markdownTokens } from "~/lib/views/markdown";
import { toSentence } from "~/lib/domain/text";
import { readAnswer } from "~/lib/translator/workers-ai";

describe("Markdown in existing texts", () => {
	it("keeps code literal and removes formatting from plain descriptions", () => {
		expect(markdownText("Visit [**Atlas**](https://example.org/) and ++[[Maps]]++.")).toBe("Visit Atlas and Maps.");
		expect(markdownText("> ~~Before~~ *after*")).toBe("Before after");
		expect(markdownText("`++[[Maps]]++`")).toBe("++[[Maps]]++");
		expect(markdownText("C++ and C++")).toBe("C++ and C++");
	});

	it("only recognises exact underline tags and preserves nested emphasis", () => {
		for (const source of ["<u>*note*</u>", "++*note*++"]) {
			expect(markdownTokens(source)[0]).toMatchObject({ type: "paragraph", tokens: [
				{ type: "underline", tokens: [{ type: "em", text: "note" }] },
			] });
		}
		expect(markdownText('<u onclick="alert(1)">note</u>')).toBe('<u onclick="alert(1)">note</u>');
	});

	it("preserves line breaks and fences in summaries", () => {
		const summary = "A sample\n```\nconst i = 1;\n```";
		expect(toSentence(summary, 320)).toBe(summary);
		expect(readAnswer({
			kind: "item", target: "1", from: "fr", to: "en", sourceAt: "2026-12-29T00:00:00Z",
			fields: { summary: summary.replace("A sample", "Un exemple") },
		}, { response: `<summary-x>${summary}</summary-x>` }, "x")).toEqual({ summary });
	});
});
