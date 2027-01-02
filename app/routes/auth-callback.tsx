import { data, redirect } from "react-router";
import { HOME, pagePath, safeInternalPath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/auth-callback";

/** Return from sign-in or linking a new account. Not used by the demo. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const { auth, session, user } = getServices(context);
	if (!auth.finishSignIn) throw data(null, { status: 404 });
	const url = new URL(request.url);
	// From our own signed cookie, and still checked: never an outside address.
	const pending = session.takeNext();
	const next = safeInternalPath(pending, HOME);
	const link = session.takeLink();
	const missingEmail = /error getting user email from external provider|email (?:not found|is required)/i.test(url.searchParams.get("error_description") ?? "");
	if (link) {
		const valid = pending && user?.id === link.userId && link.expires > Date.now();
		const linked = valid && await auth.finishLink?.(url, link.provider, link.userId).catch(() => false);
		if (linked) session.changeAccount();
		session.setFlash(linked ? "account_linked" : missingEmail ? "provider_email" : url.searchParams.get("error") === "access_denied" ? "link_cancelled" : "link_failed");
		return redirect(pagePath("signIn", { next }), 303);
	}
	// Never let a late callback replace an already active account.
	const result = !pending || user ? "sign_in_expired" : await auth.finishSignIn(url).catch(() => "sign_in_failed" as const);
	session.setFlash(result === "sign_in_failed" && missingEmail ? "provider_email" : result);
	if (result === "signed_in") {
		session.changeAccount();
		return redirect(next, 303);
	}
	return redirect(pagePath("signIn", { next }), 303);
}
