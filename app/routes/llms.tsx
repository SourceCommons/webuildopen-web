import { getServices } from "~/lib/services.server";
import { markdownResponse, siteMarkdown } from "~/lib/views/plain-text";
import type { Route } from "./+types/llms";

/** In English at the address that assistants know, in French when it is asked for. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const { repository, origin } = getServices(context);
	return markdownResponse(await siteMarkdown(new URL(request.url).searchParams.get("lang") === "fr" ? "fr" : "en", repository, origin));
}
