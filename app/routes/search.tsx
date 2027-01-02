import { redirect } from "react-router";
import { ItemList } from "~/components/items";
import { CommunityNames, TopicLabels, useTexts } from "~/components/shell";
import { tagRefs } from "~/lib/domain/tags";
import { LIMITS } from "~/lib/domain/limits";
import { findSpace, isNameOf } from "~/lib/domain/spaces";
import { sameWords } from "~/lib/domain/text";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { bothLangs, communityPath, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { findItems } from "~/lib/views/find";
import { peoplePictures } from "~/lib/views/pictures";
import { pageInfo } from "~/lib/views/page";
import { communityRef, listEntry } from "~/lib/views/present";
import type { Route } from "./+types/search";

export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const params = new URL(request.url).searchParams;
	const fromHome = params.get("from") === "home";
	const typed = (params.get("q") ?? "").trim();
	// Left empty, the search on the front page opens the list of communities.
	if (fromHome && !typed) throw redirect(pagePath(lang, "communities"));
	// A French search often starts with an article, which the name of a community does not have.
	const bare = fromHome && lang === "fr" ? typed.replace(/^des\s+/i, "") : typed;
	const { repository } = getServices(context);
	const spaces = typed ? await repository.spaces() : [];
	const query = (findSpace(spaces, typed) ? typed : bare).slice(0, LIMITS.query);
	const { items, address, close, tagIds, tagDetails } = await findItems(repository, query);
	const community = findSpace(spaces, query) ?? spaces.find((space) => Object.values(space.names).some((name) => sameWords(name, query)));
	// An exact community name on the front page opens that community directly.
	if (community && isNameOf(community, query) && fromHome && !tagIds.length) throw redirect(communityPath(community.slugs[lang]));
	return {
		page: pageInfo(lang, {
			title: query ? t(lang, "search.title", { query }) : t(lang, "search.button"),
			description: t(lang, "search.empty"),
			alternates: bothLangs((other) => pagePath(other, "search", query ? { q: query } : undefined)),
			noindex: true,
		}),
		query,
		address, close, tags: tagRefs(lang, tagIds, tagDetails),
		communities: community ? [communityRef(lang, community)] : [],
		entries: items.map((item) => listEntry(lang, item)),
		pictures: await peoplePictures(repository, items),
	};
}

export default function Search({ loaderData }: Route.ComponentProps) {
	const { lang, t, plural } = useTexts();
	const { page, query, address, close, tags, communities, entries, pictures } = loaderData;
	return (
		<>
			<h1>{page.title}</h1>
			{!query && <p><a href={pagePath(lang, "resources")}>{t("search.browse")}</a></p>}
			{communities.length > 0 && (
				<section>
					<h2>{t("search.community")}</h2>
					<CommunityNames communities={communities} />
				</section>
			)}
			{tags.length > 0 && <section>
				<h2>{t(tags.length === 1 ? "facts.topic" : "facts.topics")}</h2>
				<TopicLabels topics={tags} />
			</section>}
			{entries.length > 0 && (
				<>
					{close ? <h2>{t("search.close")}</h2> : <p className="meta">{plural("search.count", entries.length)}</p>}
					<ItemList entries={entries} pictures={pictures} />
				</>
			)}
			{query && (close || entries.length === 0) && (
				<>
					<p>
						{t(close ? "search.not_quite" : address ? "search.none_address" : communities.length ? "search.no_pages" : "search.none")}{" "}
						<a href="#site-search">{t("search.retry")}</a>
					</p>
					<p className="row">
						{address ? (
							<a className="button primary" href={pagePath(lang, "add", { address })}>
								{t("search.add_address")}
							</a>
						) : (
							<>
								<a className="button primary" href={pagePath(lang, "add", { kind: "missing", title: query })}>
									{t("search.create")}
								</a>
								<a className="button" href={pagePath(lang, "add", { kind: "project", title: query })}>
									{t("add.link.project")}
								</a>
							</>
						)}
					</p>
					<p><a href={pagePath(lang, "resources")}>{t("search.browse")}</a></p>
				</>
			)}
		</>
	);
}
