import { data } from "react-router";
import { readForm } from "~/lib/http/forms";
import { prefill } from "~/lib/importer/prefill.server";
import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/import";

export function loader() {
	throw data(null, { status: 404 });
}

/** Only the address leaves the form. Files and personal edits stay in the browser. */
export async function action({ request, context }: Route.ActionArgs) {
	const services = getServices(context);
	const form = await readForm(request, services);
	const address = String(form.get("url") ?? "").slice(0, services.limits.url);
	const own = services.user ? await services.ownRepositories.list(false) : [];
	const page = await prefill(services, address, own);
	return Response.json(page, { headers: { "Cache-Control": "private, no-store" } });
}
