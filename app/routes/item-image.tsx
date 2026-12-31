import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/item-image";

export async function loader({ params, context, request }: Route.LoaderArgs) {
	const { repository, images } = getServices(context);
	const image = await repository.images?.get(params.id, params.version);
	if (!image) throw new Response(null, { status: 404 });
	if (images && new URL(request.url).searchParams.has("share")) {
		try {
			const result = await images.input(new Blob([image]).stream())
				.transform({ width: 1200, height: 630, fit: "pad", background: "#f5f5f5" })
				.output({ format: "image/jpeg", anim: false });
			const response = result.response();
			if (response.ok && response.headers.get("Content-Type") === "image/jpeg") {
				return new Response(response.body, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" } });
			}
		} catch {
			// The full image remains available even if the transformation quota runs out.
		}
	}
	return new Response(image, { headers: {
		"Content-Type": "image/webp",
		"Cache-Control": "private, no-store",
		"Content-Security-Policy": "default-src 'none'; sandbox",
	} });
}
