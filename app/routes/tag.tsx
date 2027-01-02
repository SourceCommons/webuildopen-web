import { redirect } from "react-router";
import { ItemList } from "~/components/items";
import { TopicLabel, useTexts, WebLink } from "~/components/shell";
import { tagById, tagPath } from "~/lib/domain/tags";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { bothLangs } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { collection, pageInfo } from "~/lib/views/page";
import { listEntry } from "~/lib/views/present";
import type { Route } from "./+types/tag";

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const id = /-(Q[1-9]\d{0,11})$/.exec(params.tag)?.[1];
	if (!id) throw new Response(null, { status: 404 });
	const { repository, origin } = getServices(context);
	const items = await repository.listItems({ anyTags: [id] });
	const tag = tagById.get(id) ?? items.flatMap(item => item.tagDetails ?? []).find(one => one.id === id);
	if (!tag) throw new Response(null, { status: 404 });
	if (new URL(request.url).pathname !== tagPath(lang, tag)) throw redirect(tagPath(lang, tag));
	const entries = items.map(item => listEntry(lang, item));
	return {
		page: pageInfo(lang, {
			title: tag.name, titleLang: "en", description: t(lang, "topic.intro", { name: tag.name }),
			alternates: bothLangs(other => tagPath(other, tag)), noindex: !entries.length,
			jsonLd: collection(origin, tag.name, entries.map(entry => entry.ref)),
		}),
		tag, entries,
	};
}

export default function Tag({ loaderData: { tag, entries } }: Route.ComponentProps) {
	const { lang, t } = useTexts();
	return <>
		<h1 lang="en"><TopicLabel {...tag} /></h1>
		<ItemList entries={entries} empty={t("tags.empty")} />
		<p className="meta">{lang === "fr" && tag.fr !== tag.name && <>{tag.fr} · </>}
			<WebLink trusted href={`https://www.wikidata.org/wiki/${tag.id}`}>Wikidata ({tag.id})</WebLink>
		</p>
	</>;
}
