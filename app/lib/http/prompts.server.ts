import { z } from "zod";
import { AUDIENCES, type NewPrompt } from "../domain/ratings";
import { guessLang } from "../domain/text";
import type { Lang } from "../domain/types";
import type { Services } from "../services.server";
import { translateText } from "../translator/experts";
import { checkRate, line, parseForm, verbatim } from "./forms";
import { tagField } from "./tags";

export const promptSchema = (limits: Services["limits"]) => z.object({
	title: line(limits.title, "error.title.required"), body: verbatim(limits.prompt, "error.prompt.body"),
	audience: z.enum(AUDIENCES, { error: "error.choice" }), shareFiles: z.string(), tags: tagField(true),
});
type Written = z.infer<ReturnType<typeof promptSchema>>;

/** What a form or a draft says, checked again each time. */
export function readPrompt(values: FormData | Record<string, string>, limits: Services["limits"]) {
	if (values instanceof FormData) return parseForm(promptSchema(limits), values);
	const form = new FormData();
	for (const [name, value] of Object.entries(values)) form.set(name, value);
	return parseForm(promptSchema(limits), form);
}

/** Saves a prompt with its title in the other language. The prompt itself is never rewritten. */
export async function savePrompt(services: Services, lang: Lang, { shareFiles, ...written }: Written, id?: string): Promise<string> {
	await checkRate(services, "publish");
	const from = guessLang(written.body) ?? guessLang(written.title) ?? lang;
	const title = await translateText(services.expertEngine, from, written.title);
	const prompt: NewPrompt = {
		...written, lang: from, sharesFiles: shareFiles === "yes", translated: title && { to: title.to, title: title.text.slice(0, 160) },
	};
	return services.repository.ratings.savePrompt(prompt, id);
}
