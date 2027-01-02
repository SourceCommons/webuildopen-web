import { data, redirect } from "react-router";
import { z } from "zod";
import { EMPTY_STATS, REACTIONS } from "~/lib/domain/types";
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
	const json = request.headers.get("Accept") === "application/json";
	const headers = { "Cache-Control": "private, no-store" };
	const next = safeInternalPath(form.get("next"), "/");
	if (form.has("message")) {
		const vote = z.object({
			message: z.string().min(1).max(100), choice: z.enum(["like", "remove"]),
		}).safeParse(Object.fromEntries(form));
		if (!vote.success || form.has("item")) throw data(null, { status: 400 });
		const result = await attempt(async () => {
			await checkRate(services, "edit");
			return services.repository.voteMessage(vote.data.message, vote.data.choice === "like");
		});
		if (result.error) throw data(null, { status: 400 });
		const { total, mine } = result.value;
		return json ? Response.json({ ...EMPTY_STATS, like: total, mine: mine ? "like" : null }, { headers }) : redirect(next, 303);
	}
	const input = z.object({
		item: z.string().min(1).max(100), choice: z.enum([...REACTIONS, "remove"]),
	}).safeParse(Object.fromEntries(form));
	if (!input.success) throw data(null, { status: 400 });
	const { item, choice } = input.data;
	if (choice !== "like" && choice !== "remove") {
		const page = (await services.repository.getItems([item])).get(item);
		if (page?.isMissing || page?.type === "build") throw data(null, { status: 400 });
	}
	const result = await attempt(async () => {
		await checkRate(services, "edit");
		await services.repository.react(item, choice === "remove" ? null : choice);
	});
	if (result.error) throw data(null, { status: 400 });
	if (json) {
		const stats = (await services.repository.getItems([item])).get(item)?.stats;
		if (!stats) throw data(null, { status: 404 });
		return Response.json(stats, { headers });
	}
	return redirect(next, 303);
}
