import { expect, it } from "vitest";
import { tally } from "../../app/lib/domain/ratings";
import { readPrompt } from "../../app/lib/http/prompts.server";
import { LIMITS } from "../../app/lib/domain/limits";
import { fileSize, proPrices } from "../../app/lib/views/ratings";

it("keeps a prompt as it was written", () => {
	const form = { title: " A\tprompt ", audience: "everyone", shareFiles: "", asksTags: "yes", keyword: "" };
	const body = "if x:\r\n\treturn a\tb\n\n\n\n    done\u202e";
	expect(readPrompt({ ...form, body: `\n  \n${body}\n\n` }, LIMITS).value).toMatchObject({ title: "Aprompt", body: "if x:\n\treturn a\tb\n\n\n\n    done" });
	expect(readPrompt({ ...form, body: "\tfirst line" }, LIMITS).value?.body).toBe("\tfirst line");
	expect(readPrompt({ ...form, body: " \n\t " }, LIMITS).errors).toMatchObject({ body: { key: "error.prompt.body" } });
});

it("averages the stars, and leaves out comments without stars", () => {
	const { average, bins } = tally([{ stars: 5 }, { stars: 4 }, { stars: null }]);
	expect(average).toBe(4.5);
	expect(bins.map(({ count }) => count)).toEqual([1, 1, 0, 0, 0]);
	expect(tally([{ stars: null }]).average).toBeNull();
});

it("writes prices and sizes as each language does", () => {
	expect(proPrices("fr").map((price) => price.replaceAll("\u00a0", " "))).toEqual(["4,99 $ CA", "3,99 $ US", "3,99 €"]);
	expect(proPrices("en")).toEqual(["CA$4.99", "US$3.99", "€3.99"]);
	expect(fileSize("en", 3 * 1024 * 1024)).toBe("3 MB");
});
