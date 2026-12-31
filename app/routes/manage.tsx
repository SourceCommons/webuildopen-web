import { data, redirect } from "react-router";
import { z } from "zod";
import { ErrorText } from "~/components/forms";
import { BuiltForm } from "~/components/item-actions";
import { ItemTabs } from "~/components/item-tabs";
import { CsrfField, useTexts } from "~/components/shell";
import { TeamEditor } from "~/components/team";
import { teamChange } from "~/lib/domain/team";
import { address, attempt, checkRate, type FormErrors, line, parseForm, readForm, resourceType, typedValues } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { homePath, itemPath, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { discussionCount, itemAlternates, itemCrumbs, itemTabs, management, requireItem } from "~/lib/views/item-page";
import { pageInfo } from "~/lib/views/page";
import { itemRef } from "~/lib/views/present";
import type { Route } from "./+types/manage";

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, user, limits } = getServices(context);
	const item = await requireItem(repository, lang, params.slug, "manage");
	const here = itemPath(lang, item.slugs[lang], "manage");
	if (!user) throw redirect(pagePath(lang, "signIn", { next: here }));
	const links = await repository.linksOf([item.id]);
	const rights = management(item, links, user);
	if (!rights.allowed) throw redirect(itemPath(lang, item.slugs[lang]));
	const [count, team] = await Promise.all([
		discussionCount(repository, item), rights.team ? repository.team(item.id) : [],
	]);
	const people = await repository.getItems(team.flatMap(member => member.profile ?? []));
	const name = itemRef(lang, item).title;
	return {
		page: pageInfo(lang, {
			title: t(lang, "tabs.manage") + " · " + name, description: name, noindex: true,
			alternates: itemAlternates(item, "manage"), crumbs: itemCrumbs(lang, item, "tabs.manage"),
		}),
		name, rights, limits,
		tabs: itemTabs(lang, item, count, links, user),
		members: team.map(member => {
			const person = member.profile && people.get(member.profile);
			return { ...member, ref: person ? itemRef(lang, person) : null };
		}),
	};
}

export async function action({ request, params, context }: Route.ActionArgs) {
	const lang = requestLang(request);
	const services = getServices(context);
	const { repository, user, session, limits } = services;
	if (!user) throw data(null, { status: 403 });
	const form = await readForm(request, services);
	const item = await requireItem(repository, lang, params.slug, "manage", 307);
	const rights = management(item, await repository.linksOf([item.id]), user);
	const intent = String(form.get("intent"));
	const refuse = (errors: FormErrors) => data({
		intent, errors, values: intent === "built" ? typedValues(form) : {},
	}, { status: 400 });

	if (intent === "team" && rights.team) {
		const result = await attempt(async () => {
			await checkRate(services, "link");
			await repository.changeTeam(item.id, teamChange(form));
		});
		if (result.error) return refuse({ form: result.error });
		return redirect(itemPath(lang, item.slugs[lang], "manage") + "#team", 303);
	}
	if (intent === "built" && rights.resolve) {
		const parsed = parseForm(z.object({
			url: address(limits, "error.url"), type: resourceType, license: line(limits.license),
		}), form);
		if (parsed.errors) return refuse(parsed.errors);
		const { url, type, license } = parsed.value;
		if (!url) return refuse({ url: { key: "error.url" } });
		const result = await attempt(() => repository.markBuilt(item.id, { url, type, license: license || null }));
		if (result.error) return refuse({ url: result.error });
		session.setFlash("built");
		return redirect(itemPath(lang, item.slugs[lang]), 303);
	}
	if (intent === "delete" && rights.remove) {
		if (form.get("sure") !== "yes") return refuse({ delete: { key: "error.delete.unsure" } });
		const result = await attempt(() => repository.deleteItem(item.id));
		if (result.error) return refuse({ delete: result.error });
		session.setFlash("deleted");
		return redirect(homePath(lang), 303);
	}
	throw data(null, { status: 403 });
}

export default function Manage({ loaderData, actionData }: Route.ComponentProps) {
	const { t } = useTexts();
	const { tabs, name, rights, members, limits } = loaderData;
	return <>
		<ItemTabs tabs={tabs} current="manage" />
		<div className="manage-page">
			<h1>{name}</h1>
			{rights.resolve && <BuiltForm failed={actionData?.intent === "built" ? actionData : undefined} limits={limits} />}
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
