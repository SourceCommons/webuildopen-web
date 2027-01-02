import { isPeople, ITEM_TYPES } from "~/lib/domain/types";
import { visitorLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { feedPath, homePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { atomFeed } from "~/lib/views/feed";
import type { Route } from "./+types/feed";

const FOLLOWED = { types: ITEM_TYPES.filter((type) => !isPeople(type)), newest: 30 };

export async function loader({ request, context }: Route.LoaderArgs) {
	const { repository, origin, user } = getServices(context);
	const lang = visitorLang(request);
	// Shared by everyone, unless the text or the pages depend on who reads.
	const shared = new URL(request.url).searchParams.get("lang") === lang && !user;
	const title = t(lang, "feed.title", { name: t(lang, "site.name") });
	return atomFeed(lang, { title, self: feedPath(lang), page: homePath(lang), origin, shared }, await repository.listItems(FOLLOWED));
}
