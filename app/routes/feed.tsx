import { data } from "react-router";
import { slugify } from "~/lib/domain/text";
import { isPeople, ITEM_TYPES } from "~/lib/domain/types";
import { visitorLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { communityPath, feedPath, homePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { atomFeed } from "~/lib/views/feed";
import type { Route } from "./+types/feed";

const FOLLOWED = { types: ITEM_TYPES.filter((type) => !isPeople(type)), newest: 30 };

/** What was added to the site, or to one community at its short address followed by ".atom". */
export async function loader({ request, params, context }: Route.LoaderArgs) {
	const { repository, origin, user } = getServices(context);
	const lang = visitorLang(request);
	// Shared by everyone, unless the text or the pages depend on who reads.
	const shared = new URL(request.url).searchParams.get("lang") === lang && !user;
	if (params.space === undefined) {
		const title = t(lang, "feed.title", { name: t(lang, "site.name") });
		return atomFeed(lang, { title, self: feedPath(lang), page: homePath(lang), origin, shared }, await repository.listItems(FOLLOWED));
	}
	const space = await repository.findSpace(params.space.toLowerCase()) ?? await repository.findSpace(slugify(params.space));
	if (!space) throw data(null, { status: 404 });
	const slug = space.slugs[lang];
	return atomFeed(lang, {
		title: t(lang, "feed.title", { name: space.names[lang] }), self: feedPath(lang, slug), page: communityPath(slug), origin, shared,
	}, await repository.listItems({ space: space.id, ...FOLLOWED }));
}
