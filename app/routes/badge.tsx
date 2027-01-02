import { stageOf } from "~/lib/domain/stages";
import { isLang, isPeople } from "~/lib/domain/types";
import { plural, t, usersText } from "~/lib/i18n/messages";
import { getServices } from "~/lib/services.server";
import { badgeSvg } from "~/lib/share/badge";
import type { Route } from "./+types/badge";

/** The picture that a README shows, with the number that matters for this page. */
export async function loader({ params: { lang, id }, context }: Route.LoaderArgs) {
	const { repository } = getServices(context);
	const item = isLang(lang) ? (await repository.getItems([id])).get(id) : undefined;
	if (!isLang(lang) || !item || isPeople(item.type)) throw new Response(null, { status: 404 });
	let value = t(lang, "badge.see");
	if ((item.isMissing || item.type === "build") && item.neededBy) value = plural(lang, "count.needed", item.neededBy);
	else if (item.usedBy + item.users) value = t(lang, "list.used", { who: usersText(lang, item.usedBy, item.users) });
	else if (item.type === "project") {
		const asked = (await repository.linksOf([id])).filter((link) => link.from === id && link.verb === "needs");
		const open = [...(await repository.getItems(asked.map((link) => link.to))).values()].filter((one) => stageOf(one) === "request").length;
		if (open) value = plural(lang, "badge.requests", open);
	}
	return new Response(badgeSvg(t(lang, "site.brand"), value), {
		headers: {
			"Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=3600",
			"Content-Security-Policy": "sandbox",
		},
	});
}
