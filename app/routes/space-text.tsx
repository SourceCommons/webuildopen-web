import { data } from "react-router";
import { slugify } from "~/lib/domain/text";
import { visitorLang } from "~/lib/http/lang";
import { getServices } from "~/lib/services.server";
import { communityMarkdown, markdownResponse } from "~/lib/views/plain-text";
import type { Route } from "./+types/space-text";

/** Everything a community holds as Markdown, at its short address followed by ".md". */
export async function loader({ request, params, context }: Route.LoaderArgs) {
	const { repository, origin } = getServices(context);
	const space = await repository.findSpace(params.space.toLowerCase()) ?? await repository.findSpace(slugify(params.space));
	if (!space) throw data(null, { status: 404 });
	return markdownResponse(await communityMarkdown(visitorLang(request), repository, space, origin));
}
