import { ItemList } from "~/components/items";
import { SearchForm } from "~/components/search-form";
import { CommunityNames, useTexts } from "~/components/shell";
import { isCommunity } from "~/lib/domain/spaces";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { bothLangs, feedPath, homePath, pagePath, siteTextPath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { LISTS } from "~/lib/views/lists";
import { pageInfo } from "~/lib/views/page";
import { communityRef, listEntry } from "~/lib/views/present";
import type { Route } from "./+types/home";

/** How many lines of each list the front page shows. */
const SHOWN = 5;
const COMMUNITIES = 12;
const SHOWN_LISTS = ["missing", "builds", "projects", "resources"] as const;

export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, origin } = getServices(context);
	const name = t(lang, "site.name");
	const [missing, builds, projects, resources, spaces] = await Promise.all([
		repository.listItems(LISTS.missing),
		repository.listItems(LISTS.builds),
		repository.listItems(LISTS.projects),
		repository.listItems(LISTS.resources),
		repository.spaces(),
	]);
	const communities = spaces.filter(isCommunity);
	return {
		page: pageInfo(lang, {
			title: t(lang, "home.head_title"), description: `${t(lang, "home.look")} ${t(lang, "home.intro")}`,
			alternates: bothLangs(homePath), crumbs: [], feed: feedPath(lang),
			text: siteTextPath(lang),
			jsonLd: {
				"@context": "https://schema.org", "@type": "WebSite", name,
				alternateName: ["webuildopen", "wbo"], url: origin, inLanguage: ["fr", "en"],
				publisher: { "@type": "Organization", name, url: origin, logo: `${origin}/icon-512.png` },
			},
		}),
		missing: missing.map((item) => listEntry(lang, item)),
		builds: builds.map((item) => listEntry(lang, item)),
		projects: projects.map((item) => listEntry(lang, item)),
		resources: resources.map((item) => listEntry(lang, item)),
		communities: communities.slice(0, COMMUNITIES).map((space) => communityRef(lang, space)),
		moreCommunities: communities.length > COMMUNITIES,
	};
}

export default function Home({ loaderData }: Route.ComponentProps) {
	const { lang, t } = useTexts();
	const { communities, moreCommunities } = loaderData;
	return (
		<>
			<div className="welcome">
				<h1 className="sentence">{t("home.sentence")}</h1>
				<div className="lead">
					<p><strong><span data-nosnippet="">{t("home.saying")}</span></strong></p>
					<p>{t("home.look")}</p>
					<p>{t("home.intro")}</p>
				</div>
				<SearchForm large />
				<p className="row">
					<a className="button primary" href={pagePath(lang, "add")}>{t("add.link.project")}</a>
					<a className="button" href={pagePath(lang, "add", { kind: "missing" })}>{t("add.link.missing")}</a>
				</p>
			</div>
			{/* Keep search snippets about the site. Each entry has its own page. */}
			{communities.length > 0 && (
				<section data-nosnippet="">
					<h2>{t("home.communities")}</h2>
					<CommunityNames communities={communities} />
					{moreCommunities && <p><a href={pagePath(lang, "communities")}>{t("home.communities_all")}</a></p>}
				</section>
			)}
			{/* A list with nothing yet is left out: the buttons above already invite to fill it. */}
			{SHOWN_LISTS.filter((key) => loaderData[key].length > 0).map((key) => (
				<section data-nosnippet="" className={key === "missing" ? "main-section" : undefined} key={key}>
					<h2>{t(`nav.${key}`)}{key === "missing" && <> <span className="meta">{t("tagline.missing")}</span></>}</h2>
					<ItemList listed entries={loaderData[key].slice(0, SHOWN)} />
					{loaderData[key].length > SHOWN && <p><a href={pagePath(lang, key)}>{t(`home.all.${key}`)}</a></p>}
				</section>
			))}
			<section className="example" data-nosnippet="">
				<h2>{t("home.example")}</h2>
				<ol>
					{([1, 2, 3] as const).map((step) => (
						<li key={step}>
							<h3>{t(`home.step.${step}`)}</h3>
							<p>{t(`home.story.${step}`)}</p>
						</li>
					))}
				</ol>
			</section>
			<p className="share">
				{t("home.share")}{" "}
				<a href={pagePath(lang, "add", { kind: "resource" })}>{t("add.link.resource")}</a>
			</p>
			<ul className="aside">
				<li><a href={pagePath(lang, "changes")}>{t("nav.changes")}</a></li>
				<li><a href={feedPath(lang)}>{t("feed.link")}</a></li>
			</ul>
		</>
	);
}
