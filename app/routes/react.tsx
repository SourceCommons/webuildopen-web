import { data, redirect } from "react-router";
import { z } from "zod";
import { REACTIONS } from "~/lib/domain/types";
import { attempt, checkRate, readForm } from "~/lib/http/forms";
import { safeInternalPath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/react";

export function loader() {
	throw data(null, { status: 404 });
}

export async function action({ request, context }: Route.ActionArgs) {
	const services = getServices(context);
	if (!services.user) throw data(null, { status: 403 });
	const form = await readForm(request, services);
	const input = z.object({
		item: z.string().min(1).max(100), choice: z.enum([...REACTIONS, "remove"]),
	}).safeParse(Object.fromEntries(form));
	if (!input.success) throw data(null, { status: 400 });
	const { item, choice } = input.data;
	if (choice !== "like" && choice !== "remove" && (await services.repository.getItems([item])).get(item)?.isMissing) {
		throw data(null, { status: 400 });
	}
	const result = await attempt(async () => {
		await checkRate(services, "edit");
		await services.repository.react(item, choice === "remove" ? null : choice);
	});
	if (result.error) throw data(null, { status: 400 });
	if (request.headers.get("Accept") === "application/json") {
		const stats = (await services.repository.getItems([item])).get(item)?.stats;
		if (!stats) throw data(null, { status: 404 });
		return Response.json(stats, { headers: { "Cache-Control": "private, no-store" } });
	}
	return redirect(safeInternalPath(form.get("next"), "/"), 303);
}
