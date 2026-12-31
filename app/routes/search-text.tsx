import { LIMITS } from "~/lib/domain/limits";
import { requestLang } from "~/lib/http/lang";
import { getServices } from "~/lib/services.server";
import { markdownResponse, searchMarkdown } from "~/lib/views/plain-text";
import type { Route } from "./+types/search-text";

/** What an assistant reads before it starts to build something: what exists, and who needs the same. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const { repository, origin } = getServices(context);
	const query = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, LIMITS.query);
	return markdownResponse(await searchMarkdown(requestLang(request), repository, query, origin));
}
