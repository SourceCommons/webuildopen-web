import { data, redirect } from "react-router";
import { requestLang } from "~/lib/http/lang";
import { communityPath } from "~/lib/i18n/paths";
import { languageCookie } from "~/lib/services.server";
import type { Route } from "./+types/short-address";

/** Old bookmarks, the language switch and the return from sign-in. */
export function loader({ request, params }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { pathname, searchParams } = new URL(request.url);
	// The prefix already says the language, and it is remembered: the address stays short.
	searchParams.delete("lang");
	const search = searchParams.size ? `?${searchParams}` : "";
	const old = /^\/(fr\/espaces|en\/spaces)\//i.test(pathname);
	if (!params.space || /[/\\]/.test(params.space)) throw data(null, { status: 404 });
	return redirect(communityPath(params.space) + search, {
		status: old ? 301 : 302,
		headers: { "Set-Cookie": languageCookie(request, lang), "Cache-Control": "private, no-store" },
	});
}
