import { markdownText } from "~/lib/views/markdown";
import { isCommunity } from "~/lib/domain/spaces";
import { acceptsImage, isLang } from "~/lib/domain/types";
import { t } from "~/lib/i18n/messages";
import { getServices, type Services } from "~/lib/services.server";
import { itemRef, localize, toneOf } from "~/lib/views/present";
import type { Route } from "./+types/share";

/** Only the current, readable version of the page's own image can appear on its card. */
async function screenshot({ repository, images }: Services, id: string, version: string) {
	if (!images || !repository.images) return;
	try {
		const bytes = await repository.images.get(id, version);
		if (!bytes) return;
		const result = await images.input(new Blob([bytes]).stream())
			.transform({ width: 464, height: 261, fit: "cover" })
			.output({ format: "image/png", anim: false });
		const response = result.response();
		if (!response.ok || !response.headers.get("Content-Type")?.startsWith("image/png")) return;
		const png = new Uint8Array(await response.arrayBuffer());
		let binary = "";
		for (let i = 0; i < png.length; i += 8192) binary += String.fromCharCode(...png.subarray(i, i + 8192));
		return { screenshot: `data:image/png;base64,${btoa(binary)}` };
	} catch {
		// The title and description still work when image conversion is unavailable.
		return;
	}
}

export async function loader({ params: { lang, id }, context, request }: Route.LoaderArgs) {
	if (!isLang(lang)) throw new Response(null, { status: 404 });
	const services = getServices(context);
	const query = new URL(request.url).searchParams;
	const { shareCard } = await import("~/lib/share/card.server");
	if (id) {
		const item = (await services.repository.getItems([id])).get(id);
		if (!item) throw new Response(null, { status: 404 });
		const { title, summary, body } = localize(lang, item.text).fields;
		const version = query.get("image");
		return shareCard({
			lang, kind: toneOf(itemRef(lang, item)), title, description: markdownText(summary || body),
			picture: version && acceptsImage(item) ? await screenshot(services, id, version) : undefined,
		});
	}
	const slug = query.get("community");
	if (slug) {
		const space = await services.repository.findSpace(slug);
		if (!space) throw new Response(null, { status: 404 });
		const active = isCommunity(space);
		return shareCard({
			lang, kind: active ? "community" : "topic", title: space.names[lang],
			description: space.summaries?.[lang] ?? (active ? t(lang, "space.lead") : t(lang, "topic.intro", { name: space.names[lang] })),
		});
	}
	return shareCard({ lang, kind: "site", title: t(lang, "home.sentence"), description: `${t(lang, "home.look")} ${t(lang, "home.intro")}` });
}
