import { z } from "zod";
import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/expert-photo";

export async function loader({ params, context }: Route.LoaderArgs) {
	const { repository } = getServices(context);
	const picture = z.uuid().safeParse(params.id).success && await repository.experts.photo(params.id);
	if (!picture) throw new Response(null, { status: 404 });
	return new Response(picture, { headers: { "Content-Type": "image/webp", "Cache-Control": "private, no-store" } });
}
