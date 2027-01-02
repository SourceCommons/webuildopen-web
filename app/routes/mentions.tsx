import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { getServices } from "~/lib/services.server";
import { itemRef, toneOf } from "~/lib/views/present";
import type { Route } from "./+types/mentions";

export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository } = getServices(context);
	const params = new URL(request.url).searchParams;
	const query = params.get("q")?.trim().slice(0, 100) ?? "";
	const items = await repository.mentionSuggestions(query, params.get("only") === "people");
	return Response.json(items.map(item => {
		const ref = itemRef(lang, item);
		const type = toneOf(ref);
		return { handle: "@" + item.slugs.fr, title: ref.title, type, tag: t(lang, `tag.${type}`) };
	}), { headers: { "Cache-Control": "private, no-store" } });
}
