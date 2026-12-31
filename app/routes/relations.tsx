import { data } from "react-router";
import { readForm } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { changeRelation } from "~/lib/http/relations.server";
import { type MessageKey, t } from "~/lib/i18n/messages";
import { getServices } from "~/lib/services.server";
import { linkProposals, removableLinks } from "~/lib/views/links-view";
import type { Route } from "./+types/relations";

const json = (value: unknown) => Response.json(value, { headers: { "Cache-Control": "private, no-store" } });

export function loader() {
	throw data(null, { status: 404 });
}

export async function action({ request, context }: Route.ActionArgs) {
	const lang = requestLang(request);
	const services = getServices(context);
	const { repository, origin, user } = services;
	if (!user) throw data(null, { status: 403 });
	const form = await readForm(request, services);
	const id = String(form.get("here") ?? "");
	if (!/^[\w-]{1,100}$/.test(id)) throw data(null, { status: 400 });
	const here = (await repository.getItems([id])).get(id);
	if (!here) throw data(null, { status: 404 });
	const search = form.get("intent") === "search";
	if (!search) {
		const result = await changeRelation(services, id, form);
		if (result.error) return json({ error: t(lang, result.error.key, result.error.params) });
	}
	const [links, maintained] = await Promise.all([repository.linksOf([id]), repository.maintainedItems()]);
	if (!search) {
		const items = await repository.getItems(links.flatMap((link) => [link.from, link.to]));
		return json({ mine: removableLinks(lang, here, links, items, user, maintained) });
	}
	const text = String(form.get("query") ?? "").trim().slice(0, services.limits.query);
	if (!text) return json([]);
	const proposals = await linkProposals(repository, {
		lang, here, text, origin, links, user, autocomplete: true, maintained: new Set(maintained.map((item) => item.id)),
	});
	return json(proposals.map(({ ref, choices }) => ({
		id: ref.id, title: ref.title, href: ref.href,
		type: ref.missing ? "missing" : ref.type,
		tag: ref.type === "person" ? "" : t(lang, ref.missing ? "tag.missing" : `tag.${ref.type}`),
		label: t(lang, "link.verb", { title: ref.title }),
		choices: choices.map((value) => {
			const [direction, verb] = value.split(":");
			return { value, label: t(lang, `verb.${verb}.${direction}` as MessageKey) };
		}),
	})));
}
