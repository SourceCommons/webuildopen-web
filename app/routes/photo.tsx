import { redirect } from "react-router";
import { drawingPath } from "~/lib/domain/drawings";
import { localize } from "~/lib/views/present";
import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/photo";

const IMAGES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const MAX_BYTES = 500_000;

/**
 * The public photo of someone, brought by this site: the browser of a reader never
 * calls GitHub nor Supabase. When it cannot be read, their drawing takes its place.
 */
export async function loader({ params, context, request }: Route.LoaderArgs) {
	const { repository, images } = getServices(context);
	const [photo, profiles] = await Promise.all([repository.photoOf(params.id), repository.profiles([params.id])]);
	const profile = profiles.get(params.id);
	if (!profile) throw new Response(null, { status: 404 });
	const share = new URL(request.url).searchParams.get("share");
	const sharing = share !== null;
	const card = async (portrait?: string) => {
		const { shareCard } = await import("~/lib/share/card.server");
		const lang = share === "fr" ? "fr" : "en";
		const item = profile.itemId && (await repository.getItems([profile.itemId])).get(profile.itemId);
		const fields = item ? localize(lang, item.text).fields : null;
		return shareCard({
			lang, kind: item && item.type === "organization" ? "organization" : "person",
			title: fields?.title || profile.name, description: fields?.summary || fields?.body || "",
			picture: portrait ? { portrait } : { drawing: profile.drawing ?? profile.ownDrawing },
		});
	};
	const instead = () => sharing ? card() : redirect(drawingPath(profile.ownDrawing), {
		status: 302, headers: { "Cache-Control": "public, max-age=300" },
	});
	if (!photo || (sharing && (!photo.isShown || profile.drawing !== null))) return instead();
	try {
		const answer = await fetch(photo.address, { redirect: "manual", signal: AbortSignal.timeout(4000) });
		const type = answer.headers.get("Content-Type")?.split(";")[0]?.trim() ?? "";
		if (!answer.ok || !IMAGES.has(type)) return instead();
		const image = await answer.arrayBuffer();
		if (image.byteLength > MAX_BYTES) return instead();
		if (sharing) {
			let bytes = image;
			if (type === "image/webp") {
				if (!images) return instead();
				const result = await images.input(new Blob([image]).stream()).transform({ width: 424, height: 424, fit: "cover" })
					.output({ format: "image/jpeg", anim: false });
				const converted = result.response();
				if (!converted.ok || !converted.headers.get("Content-Type")?.startsWith("image/jpeg")) return instead();
				bytes = await converted.arrayBuffer();
			}
			let binary = "";
			for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
			return card(`data:${type === "image/webp" ? "image/jpeg" : type};base64,${btoa(binary)}`);
		}
		return new Response(image, { headers: { "Content-Type": type, "Cache-Control": `${photo.isShown ? "public" : "private"}, max-age=86400` } });
	} catch (error) {
		console.error(`Reading a photo failed: ${error instanceof Error ? error.message : "unknown"}`);
		return instead();
	}
}
