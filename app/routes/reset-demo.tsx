import { data, redirect } from "react-router";
import { readForm } from "~/lib/http/forms";
import { safeInternalPath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/reset-demo";

export function loader() {
	throw data(null, { status: 404 });
}

/** Forgets everything this visitor added. Does not exist outside the demo. */
export async function action({ request, context }: Route.ActionArgs) {
	const services = getServices(context);
	if (services.config.mode !== "demo") throw data(null, { status: 404 });
	const form = await readForm(request, services);
	services.session.clear();
	services.session.setFlash("reset");
	return redirect(safeInternalPath(form.get("next"), "/"), 303);
}
