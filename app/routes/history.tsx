import { ItemTabs } from "~/components/item-tabs";
import { RevisionList } from "~/components/revisions";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { getServices } from "~/lib/services.server";
import { discussionCount, itemAlternates, itemCrumbs, itemTabs, requireItem } from "~/lib/views/item-page";
import { pageInfo } from "~/lib/views/page";
import { itemRef } from "~/lib/views/present";
import { revisionViews } from "~/lib/views/revisions";
import type { Route } from "./+types/history";

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, user } = getServices(context);
	const item = await requireItem(repository, lang, params.slug, "history");
	const [history, messageCount, links] = await Promise.all([
		repository.historyOf(item.id),
		discussionCount(repository, item),
		repository.linksOf([item.id]),
	]);
	const title = t(lang, "history.title", { title: itemRef(lang, item).title });
	return {
		page: pageInfo(lang, {
			title, description: t(lang, "history.intro"), alternates: itemAlternates(item, "history"),
			crumbs: itemCrumbs(lang, item, "tabs.history"), noindex: true,
		}),
		tabs: itemTabs(lang, item, messageCount, links, user),
		revisions: await revisionViews(repository, lang, history),
	};
}

export default function History({ loaderData }: Route.ComponentProps) {
	return (
		<>
			<ItemTabs tabs={loaderData.tabs} current="history" />
			<h1>{loaderData.page.title}</h1>
			<RevisionList revisions={loaderData.revisions} />
		</>
	);
}
