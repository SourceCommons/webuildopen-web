import { data, redirect } from "react-router";
import { z } from "zod";
import { ErrorText } from "~/components/forms";
import { ItemTabs } from "~/components/item-tabs";
import { Journey } from "~/components/journey";
import { RevisionList } from "~/components/revisions";
import { useTexts } from "~/components/shell";
import { OUTCOMES } from "~/lib/domain/stages";
import { RESOURCE_TYPES } from "~/lib/domain/types";
import { address, attempt, checkRate, type FormErrors, line, parseForm, readForm, typedValues } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { itemPath, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import type { Flash } from "~/lib/session/session";
import { discussionCount, itemAlternates, itemCrumbs, itemTabs, requireItem, stageRights } from "~/lib/views/item-page";
import { journey } from "~/lib/views/journey";
import { pageInfo } from "~/lib/views/page";
import { firstWritten, itemRef } from "~/lib/views/present";
import { revisionViews } from "~/lib/views/revisions";
import type { Route } from "./+types/history";

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, user, limits } = getServices(context);
	const item = await requireItem(repository, lang, params.slug, "history");
	const [history, messageCount, links, maintained] = await Promise.all([
		repository.historyOf(item.id),
		discussionCount(repository, item),
		repository.linksOf([item.id]),
		user ? repository.maintainedItems() : [],
	]);
	const revisions = await revisionViews(repository, lang, history);
	const title = t(lang, "history.title", { title: itemRef(lang, item).title });
	const steps = journey(item, revisions);
	return {
		page: pageInfo(lang, {
			title, description: t(lang, "history.intro"), alternates: itemAlternates(item, "history"),
			crumbs: itemCrumbs(lang, item, "tabs.history"), noindex: true,
		}),
		tabs: itemTabs(lang, item, messageCount, links, user),
		steps, goal: firstWritten(lang, item.text, "goal"),
		rights: stageRights(item, links, user, maintained), limits,
		// The steps already hold the rest.
		revisions: steps ? [] : revisions,
	};
}

export async function action({ request, params, context }: Route.ActionArgs) {
	const lang = requestLang(request);
	const services = getServices(context);
	const { repository, session, user, limits } = services;
	const form = await readForm(request, services);
	const item = await requireItem(repository, lang, params.slug, "history", 307);
	const here = itemPath(lang, item.slugs[lang], "history");
	if (!user) throw redirect(pagePath(lang, "signIn", { next: here }), 303);
	const intent = String(form.get("intent"));
	const refuse = (errors: FormErrors) => data({ intent, errors, values: typedValues(form) }, { status: 400 });
	const change = async (flash: Flash, save: () => Promise<void>, next = here) => {
		const result = await attempt(async () => {
			await checkRate(services, "edit");
			await save();
		});
		if (result.error) return refuse({ form: result.error });
		session.setFlash(flash);
		return redirect(next, 303);
	};

	switch (intent) {
		case "open": {
			const parsed = parseForm(z.object({ goal: line(limits.goal, "error.goal") }), form);
			if (parsed.errors) return refuse(parsed.errors);
			return change("build_opened", () => repository.openBuild(item.id, lang, parsed.value.goal), itemPath(lang, item.slugs[lang]));
		}
		case "built": {
			const parsed = parseForm(z.object({
				url: address(limits, "error.url"), type: z.enum(["project", ...RESOURCE_TYPES], { error: "error.type" }), license: line(limits.license),
			}), form);
			if (parsed.errors) return refuse(parsed.errors);
			const { url, type, license } = parsed.value;
			if (!url) return refuse({ url: { key: "error.url" } });
			return change("built", () => repository.markBuilt(item.id, { url, type, license: license || null }), itemPath(lang, item.slugs[lang]));
		}
		case "close": {
			const parsed = parseForm(z.object({ outcome: z.enum(OUTCOMES, { error: "error.stage.outcome" }), url: address(limits) }), form);
			if (parsed.errors) return refuse(parsed.errors);
			const { outcome, url } = parsed.value;
			if (outcome === "moved" && !url) return refuse({ url: { key: "error.url" } });
			return change("closed", () => repository.moveStage(item.id, { to: "closed", outcome, ...(outcome === "moved" && url && { url }) }));
		}
		case "reopen":
			return change("reopened", () => repository.moveStage(item.id, { to: "open" }));
		case "undo":
			return change("build_undone", () => repository.moveStage(item.id, { to: "request" }));
		default:
			throw data(null, { status: 400 });
	}
}

export default function History({ loaderData, actionData }: Route.ComponentProps) {
	const { lang, t } = useTexts();
	const { page, tabs, steps, goal, rights, limits, revisions } = loaderData;
	return (
		<>
			<ItemTabs tabs={tabs} current="history" />
			<h1>{page.title}</h1>
			{/* Above the steps: someone else may have moved the page, and the gesture is gone. */}
			<ErrorText error={actionData?.errors.form} />
			{steps ? <>
				<Journey steps={steps} goal={goal.text} goalLang={goal.lang} rights={rights} limits={limits} failed={actionData} />
				<p className="meta"><a href={`${pagePath(lang, "about")}#journey`}>{t("about.journey_title")}</a></p>
			</> : <RevisionList revisions={revisions} />}
		</>
	);
}
