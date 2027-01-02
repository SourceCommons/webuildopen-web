import { data, redirect } from "react-router";
import { z } from "zod";
import { ErrorText, Field } from "~/components/forms";
import { ProOffer } from "~/components/pro";
import { CsrfField, useTexts } from "~/components/shell";
import { attempt, checkRate, line, parseForm, readForm } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { pageInfo } from "~/lib/views/page";
import { itemRef } from "~/lib/views/present";
import type { Route } from "./+types/pro";

/** Who is on the waiting list, and what they would like reviewed. Nothing here is ever charged. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const services = getServices(context);
	const { repository, session, user } = services;
	// A guest asked to join before signing in: their own sealed draft says so, never the address alone.
	const draft = session.draft(new URL(request.url).searchParams.get("draft"));
	if (user && draft?.kind === "pro") {
		const { error } = await attempt(() => repository.ratings.pro.join());
		if (!error) {
			session.clearDraft();
			session.setFlash("waitlisted");
			throw redirect(pagePath("pro"), 303);
		}
	}
	const mine = user ? await repository.ratings.pro.mine() : null;
	const own = mine ? (await repository.maintainedItems()).filter((one) => one.type === "project" && !one.isMissing) : [];
	return {
		page: pageInfo(lang, { title: t(lang, "pro.title"), description: `${t(lang, "pro.text.projects")} ${t(lang, "pro.free")}`, path: pagePath("pro") }),
		mine, projects: own.map((one) => itemRef(lang, one)),
	};
}

export async function action({ request, context }: Route.ActionArgs) {
	const services = getServices(context);
	const { repository: { ratings }, session, user } = services;
	const form = await readForm(request, services);
	const intent = form.get("intent");
	if (!user) {
		const saved = await session.saveDraft({ kind: "pro" });
		throw redirect(pagePath("signIn", { next: saved ? `${pagePath("pro")}?draft=${saved}` : pagePath("pro") }), 303);
	}
	const parsed = parseForm(z.object({ need: line(120) }), form);
	if (parsed.errors) return data({ error: parsed.errors.need }, { status: 400 });
	const { error } = await attempt(async () => {
		await checkRate(services, "edit");
		if (intent === "leave") await ratings.pro.leave();
		else if (intent === "answers") await ratings.pro.join({ expertise: parsed.value.need, projects: form.getAll("project").map(String).slice(0, 20) });
		else await ratings.pro.join();
	});
	if (error) return data({ error }, { status: 400 });
	session.setFlash(intent === "leave" ? "waitlist_left" : intent === "answers" ? "edited" : "waitlisted");
	return redirect(pagePath("pro"), 303);
}

export default function Pro({ loaderData: { page, mine, projects }, actionData }: Route.ComponentProps) {
	const { t } = useTexts();
	return (
		<>
			<h1>{mine ? t("pro.joined") : page.title}</h1>
			{mine ? <>
				<p className="lead">{t("pro.notice")}</p>
				<form method="post" className="stack wide">
					<CsrfField />
					<Field id="need" name="need" label={t("form.optional", { label: t("pro.need") })} maxLength={120} defaultValue={mine.expertise} error={actionData?.error ?? undefined} />
					{projects.length > 0 && (
						<fieldset className="communities">
							<legend>{t("form.optional", { label: t("pro.works") })}</legend>
							<div className="picks">
								{projects.map((one) => (
									<label key={one.id}>
										<input type="checkbox" name="project" value={one.id} defaultChecked={mine.projects.includes(one.id)} />
										<span>{one.title}</span>
									</label>
								))}
							</div>
						</fieldset>
					)}
					<div className="publish-row">
						<button name="intent" value="answers" className="primary">{t("edit.button")}</button>
						<button name="intent" value="leave" className="as-link" formNoValidate>{t("pro.leave")}</button>
					</div>
				</form>
				<p className="row"><a href={pagePath("prompts")}>{t("rate.prompts.title")}</a> <a href={pagePath("reviews")}>{t("rate.projects.title")}</a></p>
			</> : <>
				<ErrorText error={actionData?.error} />
				<ProOffer joined={false} />
			</>}
		</>
	);
}
