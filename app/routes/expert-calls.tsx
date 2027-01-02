import { ItemLink } from "~/components/items";
import { useTexts } from "~/components/shell";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { EXPERT_CALLS, messagesPath, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { pageInfo } from "~/lib/views/page";
import { itemRef, localize } from "~/lib/views/present";
import type { Route } from "./+types/expert-calls";

export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository } = getServices(context);
	const builds = await repository.listItems({types:["build"]});
	const calls = builds.filter(b=>b.openCall && !b.outcome).map(build=>{
		const passage = localize(lang,build.text);
		return {item:itemRef(lang,build),summary:passage.fields.summary,language:passage.lang};
	});
	return {
		page:pageInfo(lang,{title:t(lang,"expert.share"),description:t(lang,calls.length ? "expert.open_lead" : "expert.no_calls"),
			path:EXPERT_CALLS,noindex:!calls.length}),
		calls,
	};
}

export default function ExpertCalls({loaderData}: Route.ComponentProps) {
	const { t } = useTexts();
	const { page,calls } = loaderData;
	return <div className="expert-calls">
		<h1>{page.title}</h1>
		<p className={calls.length ? undefined : "empty"}>{page.description}</p>
		{!calls.length && <p className="row">
			<a href={messagesPath()}>{t("expert.check_invites")}</a>
			<a href={pagePath("builds")}>{t("nav.builds")}</a>
		</p>}
		<p className="meta"><span aria-hidden="true" className="expert-seal" /> {t("expert.status_note")}</p>
		{calls.length>0 && <ul>
			{calls.map(({item,summary,language})=><li key={item.id}>
				<h2><ItemLink item={item} tags={false} /></h2>
				{summary && <p lang={language}>{summary}</p>}
				<a href={item.href+"/experts/write"}>{t("expert.answer_call")}<span className="visually-hidden"> · {item.title}</span></a>
			</li>)}
		</ul>}
	</div>;
}
