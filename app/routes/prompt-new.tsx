import { data, redirect } from "react-router";
import { PromptForm } from "~/components/prompt-form";
import { useTexts } from "~/components/shell";
import { attempt, type FormErrors, readForm, typedValues } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { readPrompt, savePrompt } from "~/lib/http/prompts.server";
import { joinTags } from "~/lib/http/tags";
import { t } from "~/lib/i18n/messages";
import { pagePath, promptPath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { pageInfo } from "~/lib/views/page";
import { tagChoices } from "~/lib/views/topics";
import type { Route } from "./+types/prompt-new";

/** The page of the prompt then sends the files that this browser kept. */
const sending = (id: string) => `${promptPath(id)}?files=1`;

export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const services = getServices(context);
	const { repository, session, user, limits } = services;
	const url = new URL(request.url);
	const draftId = url.searchParams.get("draft");
	const saved = session.draft(draftId);
	const draft = saved?.kind === "prompt" ? saved : null;
	let errors: FormErrors = {};
	// Nothing goes public without a last look. A private prompt for the experts was already confirmed:
	// its author pressed the button, and signing in was the only step left.
	if (user && draft?.audience === "experts" && request.method === "GET") {
		const parsed = readPrompt(draft, limits);
		if (parsed.value) {
			const { value: id, error } = await attempt(() => savePrompt(services, lang, parsed.value));
			if (id) {
				session.clearDraft();
				session.finishWriting("prompt");
				session.setFlash("waitlisted");
				throw redirect(sending(id), 303);
			}
			if (error) errors = { form: error };
		}
	}
	if (draftId && !draft) errors = { form: { key: "add.expired" } };
	return {
		page: pageInfo(lang, { title: t(lang, "prompt.add"), description: t(lang, "rate.prompts.lead"), path: promptPath(), noindex: true }),
		values: draft ?? { audience: url.searchParams.get("audience") === "experts" ? "experts" : "everyone" } as Record<string, string>,
		hasDraft: !!draft, errors, limits: { title: limits.title, prompt: limits.prompt },
		topics: tagChoices(await repository.tagProjects(), lang),
	};
}

export async function action({ request, context }: Route.ActionArgs) {
	const lang = requestLang(request);
	const services = getServices(context);
	const { session, user, limits } = services;
	const form = await readForm(request, services);
	joinTags(form);
	const refuse = (errors: FormErrors) => data({ errors, values: typedValues(form) }, { status: 400 });
	if (form.get("intent") === "discard") {
		session.clearDraft();
		session.finishWriting("prompt");
		return redirect(promptPath(), 303);
	}
	const parsed = readPrompt(form, limits);
	if (parsed.errors) return refuse(parsed.errors);
	if (!user) {
		const { title, body, audience, shareFiles, tags } = parsed.value;
		const saved = await session.saveDraft({ kind: "prompt", title, body, audience, shareFiles, tags: tags.join(",") });
		// Too long for a cookie: the copy that this browser kept comes back instead.
		if (!saved && form.get("kept") !== "yes") return refuse({ form: { key: "error.prompt.long" } });
		return redirect(pagePath("signIn", { next: saved ? `${promptPath()}?draft=${saved}` : promptPath() }), 303);
	}
	const { value: id, error } = await attempt(() => savePrompt(services, lang, parsed.value));
	if (error) return refuse({ form: error });
	session.clearDraft();
	session.finishWriting("prompt");
	session.setFlash(parsed.value.audience === "experts" ? "waitlisted" : "prompt_published");
	return redirect(sending(id), 303);
}

export default function NewPrompt({ loaderData, actionData }: Route.ComponentProps) {
	const { t } = useTexts();
	return (
		<>
			<h1>{t("prompt.add")}</h1>
			<PromptForm values={actionData?.values ?? loaderData.values} errors={actionData?.errors ?? loaderData.errors}
				limits={loaderData.limits} topics={loaderData.topics} hasDraft={loaderData.hasDraft} returned={!!actionData} />
		</>
	);
}
