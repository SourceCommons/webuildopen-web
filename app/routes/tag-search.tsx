import { requestLang } from "~/lib/http/lang";
import { suggestTags } from "~/lib/wikidata.server";
import type { Route } from "./+types/tag-search";

export async function loader({ request }: Route.LoaderArgs) {
	const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
	if (query.length < 2 || query.length > 80) return Response.json([]);
	try {
		return Response.json(await suggestTags(query, requestLang(request)), {
			headers: { "Cache-Control": "private, max-age=300" },
		});
	} catch {
		return Response.json([], { status: 503 });
	}
}
