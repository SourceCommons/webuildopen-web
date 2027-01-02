import { redirect } from "react-router";
import { ItemList } from "~/components/items";
import { PromptList } from "~/components/prompts";
import { promptEntries } from "~/lib/views/ratings";
import { TopicLabel, useTexts } from "~/components/shell";
import { storedTags, tagPath, tagRefs, topicAt } from "~/lib/domain/tags";
import { keepLang, requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { getServices } from "~/lib/services.server";
import { collection, pageInfo } from "~/lib/views/page";
import { listEntry } from "~/lib/views/present";
import type { Route } from "./+types/tag";

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const topic = topicAt(params.tag);
	if (!topic) throw new Response(null, { status: 404 });
	if (new URL(request.url).pathname !== tagPath(topic)) throw redirect(keepLang(request, tagPath(topic)), 301);
	const { repository, origin } = getServices(context);
	const tags = storedTags([topic.id]);
	const [items, prompts] = await Promise.all([repository.listItems({ anyTags: tags }), repository.ratings.prompts({ topics: tags })]);
	if (!items.length && !prompts.length && topic.id.startsWith("k:")) throw new Response(null, { status: 404 });
	const entries = items.map(item => listEntry(lang, item));
	const [tag] = tagRefs(lang, [topic.id]);
	const name = tag?.name ?? topic.name;
	return {
		page: pageInfo(lang, {
			title: name, description: t(lang, "topic.intro", { name }),
			path: tagPath(topic), noindex: !entries.length && !prompts.length,
			jsonLd: collection(origin, name, entries.map(entry => entry.ref)),
		}),
		tag: { id: topic.id, name }, entries, prompts: await promptEntries(repository, lang, prompts),
	};
}

export default function Tag({ loaderData: { tag, entries, prompts } }: Route.ComponentProps) {
	const { t } = useTexts();
	return <>
		<h1><TopicLabel {...tag} /></h1>
		<ItemList entries={entries} empty={t("tags.empty")} />
		{prompts.length > 0 && <section>
			<h2 id="prompts">{t("prompt.tags")}</h2>
			<PromptList prompts={prompts} />
		</section>}
	</>;
}
