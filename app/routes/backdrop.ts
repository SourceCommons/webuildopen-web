import { DRAWING_POLICY } from "~/lib/http/security";
import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/backdrop";

/** The drawing behind the title of a group build. A new one gets a new address. */
export async function loader({ params, context }: Route.LoaderArgs) {
	const picture = await getServices(context).repository.backdrops.get(params.id, params.version);
	if (!picture) throw new Response(null, { status: 404 });
	return new Response(picture, { headers: {
		"Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=86400", "Content-Security-Policy": DRAWING_POLICY,
	} });
}
