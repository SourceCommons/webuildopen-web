import { data, redirect } from "react-router";
import { DomainError } from "~/lib/domain/errors";
import { extensionOf, FILE_LIMITS, IMAGE_TYPES } from "~/lib/domain/ratings";
import { attempt, checkRate, readForm } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { promptPath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/prompt-files";

/** One file, for the people the database lets read it. Images show in the page, the rest is downloaded. */
export async function loader({ params, context }: Route.LoaderArgs) {
	const { repository: { ratings } } = getServices(context);
	const prompt = params.file ? await ratings.prompt(params.prompt) : null;
	const file = prompt?.files.find(({ id }) => id === params.file);
	const content = file && await ratings.files?.get(params.prompt, file.id);
	if (!file || !content) throw data(null, { status: 404 });
	const image = IMAGE_TYPES[extensionOf(file.name)];
	const name = file.name.replace(/[^\w. -]/g, "_");
	return new Response(content, {
		headers: {
			"Content-Type": image ?? "application/octet-stream", "Content-Length": String(file.size),
			"Content-Disposition": `${image ? "inline" : "attachment"}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
			"Cache-Control": "private, no-store", "X-Robots-Tag": "noindex",
		},
	});
}

const nameOf = (name: string) => name.normalize("NFC").replace(/[\p{Cc}/\\]/gu, " ").trim().slice(-120);

/**
 * The script sends one file for each request, as it is, so that a large one never has to fit in
 * memory. Without it, a form sends small files together.
 */
export async function action({ request, params, context }: Route.ActionArgs) {
	const services = getServices(context);
	const { repository: { ratings: { files } }, session, user } = services;
	const byForm = request.headers.get("Content-Type")?.startsWith("multipart/form-data");
	if (!user || !files) throw data(null, { status: 403 });
	if (byForm) {
		const form = await readForm(request, services, FILE_LIMITS.everyone.total + 64 * 1024);
		const { error } = await attempt(async () => {
			for (const file of form.getAll("file")) {
				if (file instanceof File && file.size) {
					await checkRate(services, "edit");
					await files.add(params.prompt, nameOf(file.name), file.size, file.stream());
				}
			}
		});
		if (!error) session.setFlash("edited");
		return redirect(`${promptPath(params.prompt)}${error ? `?refused=${error.key}` : ""}#files`, 303);
	}
	if (!session.matchesCsrfToken(request.headers.get("X-Form-Token"))) throw data(null, { status: 403 });
	const size = Number(request.headers.get("Content-Length"));
	const { error } = await attempt(async () => {
		const name = nameOf(decodeURIComponent(request.headers.get("X-File-Name") ?? ""));
		if (!size || !request.body) throw new DomainError("error.files.empty");
		if (size > FILE_LIMITS.experts.each) throw new DomainError("error.files.one");
		await checkRate(services, "edit");
		await files.add(params.prompt, name, size, request.body);
	});
	if (!error) return new Response(null, { status: 204 });
	return Response.json({ message: t(requestLang(request), error.key, error.params), full: /\.(many|heavy)$/.test(error.key) }, { status: 400 });
}
