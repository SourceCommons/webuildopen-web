import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { getServices } from "~/lib/services.server";
import { localize } from "~/lib/views/present";
import type { Route } from "./+types/mentions";

export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository } = getServices(context);
	const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100) ?? "";
	const items = await repository.mentionSuggestions(query);
	return Response.json(items.map(item => ({
		handle: "@" + item.slugs.fr, title: localize(lang, item.text).fields.title,
		type: item.isMissing ? "missing" : item.type,
		tag: t(lang, item.isMissing ? "tag.missing" : `tag.${item.type}`),
	})), { headers: { "Cache-Control": "private, no-store" } });
}
