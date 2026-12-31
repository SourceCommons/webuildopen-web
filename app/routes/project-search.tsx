import { requestLang } from "~/lib/http/lang";
import { getServices } from "~/lib/services.server";
import { projectMatches } from "~/lib/views/solutions";
import type { Route } from "./+types/project-search";

export async function loader({ request, context }: Route.LoaderArgs) {
	const { repository, limits } = getServices(context);
	const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, limits.query) ?? "";
	return Response.json(await projectMatches(repository, requestLang(request), query), {
		headers: { "Cache-Control": "private, no-store" },
	});
}
