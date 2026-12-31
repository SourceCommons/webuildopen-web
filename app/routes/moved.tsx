import { redirect } from "react-router";
import { requestLang } from "~/lib/http/lang";
import { MOVED, pagePath } from "~/lib/i18n/paths";
import type { Route } from "./+types/moved";

/** An address that changed keeps leading to its page. */
export function loader({ request }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { pathname, search } = new URL(request.url);
	const page = MOVED[lang][pathname.split("/")[2]?.toLowerCase() ?? ""];
	throw redirect(page ? pagePath(lang, page) + search : `/${lang}`, 301);
}
