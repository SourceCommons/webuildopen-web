import { redirect } from "react-router";
import { visitorLang } from "~/lib/http/lang";
import { homePath } from "~/lib/i18n/paths";
import type { Route } from "./+types/root-redirect";

/** "/" leads to the last language read, else to the browser's, else to English. */
export function loader({ request }: Route.LoaderArgs) {
	const lang = visitorLang(request);
	return redirect(homePath(lang), { status: 302, headers: { Vary: "Accept-Language, Cookie" } });
}
