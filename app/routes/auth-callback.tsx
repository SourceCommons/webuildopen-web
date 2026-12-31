import { data, redirect } from "react-router";
import { visitorLang } from "~/lib/http/lang";
import { homePath, langFromPath, pagePath, safeInternalPath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/auth-callback";

/** Return from sign-in or linking a new account. Not used by the demo. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const { auth, session, user } = getServices(context);
	if (!auth.finishSignIn) throw data(null, { status: 404 });
	const url = new URL(request.url);
	// From our own signed cookie, and still checked: never an outside address.
	const pending = session.takeNext();
	const fallback = visitorLang(request);
	const next = safeInternalPath(pending, homePath(fallback));
	const link = session.takeLink();
	if (link) {
		const valid = pending && user?.id === link.userId && link.expires > Date.now();
		const linked = valid && await auth.finishLink?.(url, link.provider, link.userId).catch(() => false);
		if (linked) session.changeAccount();
		session.setFlash(linked ? "account_linked" : url.searchParams.get("error") === "access_denied" ? "link_cancelled" : "link_failed");
		return redirect(pagePath(langFromPath(next) ?? fallback, "signIn", { next }), 303);
	}
	// Never let a late callback replace an already active account.
	const result = !pending || user ? "sign_in_expired" : await auth.finishSignIn(url).catch(() => "sign_in_failed" as const);
	session.setFlash(result);
	if (result === "signed_in") {
		session.changeAccount();
		return redirect(next, 303);
	}
	return redirect(pagePath(langFromPath(next) ?? fallback, "signIn", { next }), 303);
}
