import { data, redirect } from "react-router";
import { z } from "zod";
import { ErrorText } from "~/components/forms";
import { Markdown } from "~/components/markdown";
import { CsrfField, useShell, useTexts, WebLink } from "~/components/shell";
import { parseHttpsUrl } from "~/lib/domain/urls";
import { attempt, checkRate, readForm } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { itemPath, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { pageInfo } from "~/lib/views/page";
import { itemRef } from "~/lib/views/present";
import type { Route } from "./+types/pending";

export async function loader({ request, context, params }: Route.LoaderArgs) {
	const services = getServices(context);
	services.protectConversation();
	const lang = requestLang(request);
	const id = z.uuid().safeParse(params.id).data;
	const project = id && (await services.repository.heldProjects(null,id))[0];
	if (!project) throw data(null,{status:404});
	const parent = project.request && (await services.repository.getItems([project.request])).get(project.request);
	const path = "/pending/" + project.id;
	return { project, path, parent:parent ? itemRef(lang,parent) : null,
		page:pageInfo(lang,{title:project.title,description:project.summary,path,noindex:true}) };
}

export async function action({ request, context, params }: Route.ActionArgs) {
	const services = getServices(context);
	services.protectConversation();
	await readForm(request,services);
	if (!services.user || !z.uuid().safeParse(params.id).success) throw data(null,{status:403});
	const result = await attempt(async () => {
		await checkRate(services,"publish");
		return services.repository.claimProject(params.id);
	});
	if (result.error) return data({error:result.error},{status:400});
	services.session.setFlash("published");
	return redirect(itemPath(result.value.slugs.en),303);
}

export default function Pending({loaderData, actionData}: Route.ComponentProps) {
	const { t } = useTexts();
	const user = useShell()?.user;
	const { project, parent, path } = loaderData;
	const url = project.url && parseHttpsUrl(project.url);
	const service = project.network === "github" ? "GitHub" : "X";
	return <article className="manage-page">
		{parent && <nav className="path"><a href={parent.href}>← {parent.title}</a></nav>}
		<div className="held-project">
			<p>{t("drafts.waiting")}</p>
			<h1 lang={project.lang}>{project.title}</h1>
			<Markdown value={project.summary} lang={project.lang} />
			{project.body && <Markdown value={project.body} lang={project.lang} />}
			{url && <WebLink href={url}>{url}</WebLink>}
		</div>
		<ErrorText error={actionData?.error} />
		{!project.eligible && <p>{project.network === "email" ? t("drafts.owner_email") : t("drafts.owner_info",{service})}</p>}
		{!user ? <a className="button primary" href={pagePath("signIn",{next:path})}>{t("drafts.verify")}</a>
			: project.eligible ? <form method="post"><CsrfField /><button className="primary">{t("drafts.confirm")}</button></form>
			: <form method="post" action="/actions/sign-out"><CsrfField />
				<input name="next" type="hidden" value={path} /><button name="intent" value="switch">{t("expert.switch")}</button>
			</form>}
	</article>;
}
