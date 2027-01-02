import { redirect } from "react-router";
import { z } from "zod";
import type { Rated } from "../domain/ratings";
import { guessLang } from "../domain/text";
import type { Lang } from "../domain/types";
import { pagePath } from "../i18n/paths";
import type { Services } from "../services.server";
import { translateText } from "../translator/experts";
import { attempt, checkRate, type FormErrors, paragraphs, parseForm } from "./forms";

const INTENTS = ["rate", "unrate", "share_rating"] as const;
export const isRatingIntent = (intent: string) => INTENTS.some((one) => one === intent);

const go = (path: string) => ({ response: redirect(path, 303) });

/**
 * What people do with the reviews of a prompt or a project. A guest writes first, signs in, then
 * confirms. Returns where to go next, or what to correct.
 */
export async function changeRatings(
	services: Services, form: FormData, lang: Lang, target: Rated, here: string,
): Promise<{ errors: FormErrors; response?: undefined } | { response: Response }> {
	const { repository: { ratings }, session, user, limits, expertEngine } = services;
	const intent = String(form.get("intent"));
	const id = "prompt" in target ? target.prompt : target.work;
	const signIn = (next: string) => go(pagePath("signIn", { next }));
	if (intent === "rate") {
		const draft = session.contribution(id);
		const draftId = form.get("draft");
		if (draftId && (draft?.draft !== draftId || draft.intent !== "rate")) {
			form.delete("draft");
			return { errors: { form: { key: "add.expired" } } };
		}
		if (draftId && form.has("discard")) {
			session.clearContribution();
			session.finishWriting(`rate:${id}`);
			return go(`${here}#reviews`);
		}
		const parsed = parseForm(z.object({
			stars: z.enum(["", "1", "2", "3", "4", "5"], { error: "error.choice" }), text: paragraphs(limits.message),
		}), form);
		if (parsed.errors) return { errors: parsed.errors };
		const { stars, text } = parsed.value;
		if (!stars && !text) return { errors: { form: { key: "error.rating.empty" } } };
		if (!user) {
			const saved = await session.saveDraft({ item: id, intent, stars, text });
			return saved ? signIn(`${here}?draft=${saved}#rate`) : { errors: { form: { key: "error.draft" } } };
		}
		const written = guessLang(text) ?? lang;
		const { error } = await attempt(async () => {
			await checkRate(services, "message");
			const translated = await translateText(expertEngine, written, text);
			await ratings.rate(target, {
				stars: stars ? Number(stars) : null, body: text, lang: written, translated: translated && { to: translated.to, body: translated.text },
				...(form.get("expert") === "yes" && { expert: true }),
			});
		});
		if (error) return { errors: { form: error } };
		if (draftId) session.clearContribution();
		session.finishWriting(`rate:${id}`);
		session.setFlash("rated");
		return go(`${here}#reviews`);
	}
	if (!user) return signIn(here);
	const rating = z.uuid().safeParse(form.get("rating")).data ?? "";
	const { error } = await attempt(async () => {
		await checkRate(services, "message");
		await (intent === "unrate" ? ratings.remove(rating) : ratings.share(rating, form.get("shown") === "yes"));
	});
	if (error) return { errors: { rating: error } };
	session.setFlash(intent === "unrate" ? "unrated" : "edited");
	return go(`${here}#reviews`);
}
