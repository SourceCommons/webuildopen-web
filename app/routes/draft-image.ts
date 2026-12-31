import { z } from "zod";
import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/draft-image";

export async function loader({ params, context }: Route.LoaderArgs) {
	const services = getServices(context);
	services.protectConversation();
	const image = services.user?.superadmin && z.uuid().safeParse(params.id).success && z.uuid().safeParse(params.revision).success
		&& await services.repository.draftImage(params.id, params.revision);
	return new Response(image || null, {
		status: image ? 200 : 404,
		headers: { "Content-Type": "image/webp", "Cache-Control": "private, no-store",
			"Content-Security-Policy": "default-src 'none'; sandbox", "X-Content-Type-Options": "nosniff" },
	});
}
