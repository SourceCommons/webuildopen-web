import { data, redirect } from "react-router";
import { ErrorText } from "~/components/forms";
import { PromptForm } from "~/components/prompt-form";
import { CsrfField, useTexts } from "~/components/shell";
import { attempt, type FormErrors, readForm, typedValues } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { readPrompt, savePrompt } from "~/lib/http/prompts.server";
import { joinTags } from "~/lib/http/tags";
import { t } from "~/lib/i18n/messages";
import { pagePath, promptPath } from "~/lib/i18n/paths";
import { getServices, type Services } from "~/lib/services.server";
import { pageInfo } from "~/lib/views/page";
import { tagChoices } from "~/lib/views/topics";
import type { Route } from "./+types/prompt-edit";

/** Only its author changes a prompt. A superadmin may still delete one that everyone reads. */
async function requirePrompt({ repository, user, protectConversation }: Services, id: string) {
	protectConversation();
	if (!user) throw redirect(pagePath("signIn", { next: promptPath(id, "edit") }), 303);
	const prompt = await repository.ratings.prompt(id);
	if (!prompt || (!prompt.mine && !user.superadmin)) throw data(null, { status: 404 });
	return prompt;
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const services = getServices(context);
	const { mine, files, title, body, audience, sharesFiles, tags } = await requirePrompt(services, params.prompt);
	const wanted = new URL(request.url).searchParams.get("audience");
	return {
		page: pageInfo(lang, { title: t(lang, "prompt.edit"), description: title, path: promptPath(params.prompt, "edit"), noindex: true }),
		id: params.prompt, mine, files, title,
		values: { title, body, audience: wanted === "experts" ? wanted : audience, shareFiles: sharesFiles ? "yes" : "", tags: tags.join(",") } as Record<string, string>,
		limits: { title: services.limits.title, prompt: services.limits.prompt },
		topics: mine ? tagChoices(await services.repository.tagProjects(), lang) : [],
	};
}

export async function action({ request, params, context }: Route.ActionArgs) {
	const lang = requestLang(request);
	const services = getServices(context);
	const form = await readForm(request, services);
	const prompt = await requirePrompt(services, params.prompt);
	joinTags(form);
	const refuse = (errors: FormErrors) => data({ errors, values: typedValues(form) }, { status: 400 });
	if (form.get("intent") === "delete") {
		if (form.get("sure") !== "yes") return refuse({ sure: { key: "error.delete.unsure" } });
		const { error } = await attempt(() => services.repository.ratings.deletePrompt(params.prompt));
		if (error) return refuse({ sure: error });
		services.session.setFlash("prompt_deleted");
		return redirect(pagePath("prompts"), 303);
	}
	const parsed = readPrompt(form, services.limits);
	if (parsed.errors) return refuse(parsed.errors);
	const { error } = await attempt(() => savePrompt(services, lang, parsed.value, params.prompt));
	if (error) return refuse({ form: error });
	services.session.setFlash(parsed.value.audience === "experts" && prompt.audience === "everyone" ? "waitlisted" : "edited");
	return redirect(promptPath(params.prompt), 303);
}

export default function EditPrompt({ loaderData, actionData }: Route.ComponentProps) {
	const { t } = useTexts();
	const { id, mine, files, title, values, limits, topics } = loaderData;
	const errors = actionData?.errors ?? {};
	return (
		<>
			<h1>{t(mine ? "prompt.edit" : "prompt.delete")}</h1>
			<p><a href={promptPath(id)}>{title}</a></p>
			{mine && <PromptForm values={errors.sure ? values : actionData?.values ?? values} errors={errors} limits={limits} topics={topics} files={files} returned />}
			<section id="delete">
				{mine && <h2>{t("prompt.delete")}</h2>}
				<form method="post" className="stack">
					<CsrfField />
					<label className="choice">
						<input type="checkbox" name="sure" value="yes" required />
						<span>{t("prompt.delete_confirm")}</span>
					</label>
					<ErrorText error={errors.sure} />
					<button name="intent" value="delete">{t("prompt.delete")}</button>
				</form>
			</section>
		</>
	);
}
