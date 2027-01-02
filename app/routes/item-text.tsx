import { requestLang } from "~/lib/http/lang";
import { isUsable } from "~/lib/domain/types";
import { t } from "~/lib/i18n/messages";
import { getServices } from "~/lib/services.server";
import { requireItem } from "~/lib/views/item-page";
import { itemMarkdown, markdownResponse, surroundings } from "~/lib/views/plain-text";
import { localize } from "~/lib/views/present";
import type { Route } from "./+types/item-text";

/** A page and its discussion as Markdown, at the same address followed by ".md". */
export async function loader({ request, params, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, origin } = getServices(context);
	const item = await requireItem(repository, lang, params.slug, "text");
	const [links, messages, spaces, team, uses] = await Promise.all([
		repository.linksOf([item.id]), repository.messagesOf(item.id), repository.spaces(item.spaces),
		item.managed ? repository.team(item.id) : [], isUsable(item) ? repository.usesOf(item.id).catch(() => []) : [],
	]);
	const [items, profiles] = await Promise.all([
		repository.getItems([...(item.solutions ?? []), ...links.flatMap((link) => [link.from, link.to]), ...team.flatMap(m => m.profile ?? [])]),
		repository.profiles([...messages, ...uses].map((one) => one.by)),
	]);
	const nameOf = (by: string) => profiles.get(by)?.name ?? t(lang, "author.gone");
	const useOf = (id: string) => uses.find((use) => use.messageId === id);
	const said = (isReview: boolean) => messages.filter(({ id }) => Boolean(useOf(id)) === isReview).map(({ id, by, at, text }) => ({
		author: nameOf(by), at, text: localize(lang, text).fields.text, domain: useOf(id)?.domain,
	}));
	return markdownResponse(itemMarkdown(lang, item, {
		...surroundings(lang, item, links, items, spaces, team), messages: said(false), reviews: said(true),
		users: uses.filter((use) => !use.messageId).map(({ by, domain }) => [nameOf(by), domain && `(@${domain})`].filter(Boolean).join(" ")),
	}, origin));
}
