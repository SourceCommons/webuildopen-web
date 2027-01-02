import { data, redirect } from "react-router";
import { ErrorText } from "~/components/forms";
import { ItemTabs } from "~/components/item-tabs";
import { CsrfField, useTexts } from "~/components/shell";
import { TeamEditor } from "~/components/team";
import { DomainError } from "~/lib/domain/errors";
import { teamChange } from "~/lib/domain/team";
import { attempt, checkRate, type FormErrors, readForm } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { HOME, itemPath, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { discussionCount, itemCrumbs, itemTabs, management, requireItem } from "~/lib/views/item-page";
import { pageInfo } from "~/lib/views/page";
import { itemRef } from "~/lib/views/present";
import type { Route } from "./+types/manage";

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, user } = getServices(context);
	const item = await requireItem(repository, request, params.slug, "manage");
	const here = itemPath(item.slugs.en, "manage");
	if (!user) throw redirect(pagePath("signIn", { next: here }));
	const links = await repository.linksOf([item.id]);
	const rights = management(item, links, user);
	if (!rights.allowed) throw redirect(itemPath(item.slugs.en));
	const [count, team] = await Promise.all([
		discussionCount(repository, item), rights.team ? repository.team(item.id) : [],
	]);
	const people = await repository.getItems(team.flatMap(member => member.profile ?? []));
	const name = itemRef(lang, item).title;
	return {
		page: pageInfo(lang, {
			title: t(lang, "tabs.manage") + " · " + name, description: name, noindex: true,
			path: itemPath(item.slugs.en, "manage"), crumbs: itemCrumbs(lang, item, "tabs.manage"),
		}),
		name, rights, experts: item.type === "build" && rights.team,
		tabs: itemTabs(item, count, links, user),
		members: team.map(member => {
			const person = member.profile && people.get(member.profile);
			return { ...member, ref: person ? itemRef(lang, person) : null };
		}),
	};
}

export async function action({ request, params, context }: Route.ActionArgs) {
	const services = getServices(context);
	const { repository, user, session } = services;
	if (!user) throw data(null, { status: 403 });
	const form = await readForm(request, services);
	const item = await requireItem(repository, request, params.slug, "manage", 307);
	const rights = management(item, await repository.linksOf([item.id]), user);
	const intent = String(form.get("intent"));
	const refuse = (errors: FormErrors) => data({ intent, errors }, { status: 400 });

	if (intent === "team" && rights.team) {
		const result = await attempt(async () => {
			await checkRate(services, "link");
			const change = teamChange(form);
			if (change.member === null && change.network === "site") {
				const person = (await repository.mentionedPages([change.identifier])).get(change.identifier);
				if (person?.type !== "person") throw new DomainError("error.team.unknown");
				change.identifier = person.id;
			}
			await repository.changeTeam(item.id, change);
		});
		if (result.error) return refuse({ form: result.error });
		return redirect(itemPath(item.slugs.en, "manage") + "#team", 303);
	}
	if (intent === "delete" && rights.remove) {
		if (form.get("sure") !== "yes") return refuse({ delete: { key: "error.delete.unsure" } });
		const result = await attempt(() => repository.deleteItem(item.id));
		if (result.error) return refuse({ delete: result.error });
		session.setFlash("deleted");
		return redirect(HOME, 303);
	}
	throw data(null, { status: 403 });
}

export default function Manage({ loaderData, actionData }: Route.ComponentProps) {
	const { t } = useTexts();
	const { tabs, name, rights, members } = loaderData;
	return <>
		{loaderData.experts ? <nav className="path"><a href={tabs.page}>← {name}</a></nav> : <ItemTabs tabs={tabs} current="manage" />}
		<div className="manage-page">
			<h1 className={loaderData.experts ? "build-title" : undefined}>{loaderData.experts ? t("tabs.manage") : name}</h1>
			{loaderData.experts && <nav className="tabs expert-tabs" aria-label={t("expert.title")}>
				<ul>
					<li><a href={tabs.manage ?? tabs.page} aria-current="page">{t("team.manage")}</a></li>
					<li><a href={tabs.page + "/experts/questionnaire"}>{t("expert.questionnaire")}</a></li>
					<li><a href={tabs.page + "/experts/review"}>{t("expert.review")}</a></li>
					<li><a href={tabs.page + "/experts/stats"}>{t("expert.stats")}</a></li>
				</ul>
			</nav>}
			{rights.team && <TeamEditor members={members} open error={actionData?.errors.form} />}
			{rights.remove && <details className="delete-page" open={actionData?.intent === "delete"}>
				<summary>{t("edit.delete_title")}</summary>
				<p>{t("edit.delete_text")}</p>
				<form method="post" className="stack">
					<CsrfField />
					<input type="hidden" name="intent" value="delete" />
					<label className="choice">
						<input type="checkbox" name="sure" value="yes" required />
						<span>{t("edit.delete_sure")}</span>
					</label>
					<ErrorText error={actionData?.errors.delete} />
					<button>{t("edit.delete_button")}</button>
				</form>
			</details>}
		</div>
	</>;
}
