import { data, redirect } from "react-router";
import { attempt, readForm } from "~/lib/http/forms";
import { homePath, langFromPath, pagePath, safeInternalPath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/sign-out";

export function loader() {
	throw data(null, { status: 404 });
}

export async function action({ request, context }: Route.ActionArgs) {
	const services = getServices(context);
	const form = await readForm(request, services);
	const next = safeInternalPath(form.get("next"), "/");
	const lang = langFromPath(new URL(next, request.url).pathname) ?? "en";
	const result = await attempt(() => services.auth.signOut());
	if (result.error) {
		services.session.setFlash("sign_out_failed");
		return redirect(pagePath(lang, "signIn", { next }), 303);
	}
	services.session.changeAccount();
	services.session.clearDraft();
	services.session.clearContribution();
	services.session.finishWriting("*");
	if (form.get("intent") === "switch") return redirect(pagePath(lang, "signIn", { next }), 303);
	services.session.setFlash("signed_out");
	const path = new URL(next, request.url).pathname;
	const privatePage = path === pagePath(lang, "news") || /\/(edit|modifier|gerer|manage)\/?$/.test(path);
	return redirect(privatePage ? homePath(lang) : next, 303);
}
