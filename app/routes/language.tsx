import { data, redirect } from "react-router";
import { isLang } from "~/lib/domain/types";
import { languageCookie } from "~/lib/http/lang";
import { HOME, pagePath, safeInternalPath } from "~/lib/i18n/paths";
import type { Route } from "./+types/language";

/** The choice made in the footer, kept for the next visits. The page stays at the same address. */
export async function action({ request }: Route.ActionArgs) {
	const form = await request.formData();
	const lang = form.get("lang");
	if (!isLang(lang)) throw data(null, { status: 400 });
	const next = new URL(safeInternalPath(form.get("next"), HOME), request.url);
	// The choice now says more than the address. In the form to add a page, it names the language of the text.
	if (next.pathname !== pagePath("add")) next.searchParams.delete("lang");
	return redirect(next.pathname + next.search, { status: 303, headers: { "Set-Cookie": languageCookie(request, lang) } });
}
