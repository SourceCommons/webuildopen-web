import { ItemList } from "~/components/items";
import { Kinds } from "~/components/kinds";
import { SearchForm } from "~/components/search-form";
import { useTexts } from "~/components/shell";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { bothLangs, feedPath, homePath, pagePath, siteTextPath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { LISTS } from "~/lib/views/lists";
import { pageInfo } from "~/lib/views/page";
import { listEntry } from "~/lib/views/present";
import type { Route } from "./+types/home";

/** How many lines of each list the front page shows. */
const SHOWN = 5;
const SHOWN_LISTS = ["missing", "builds", "projects"] as const;

export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, origin } = getServices(context);
	const name = t(lang, "site.name");
	const [missing, builds, projects] = await Promise.all([
		repository.listItems(LISTS.missing),
		repository.listItems(LISTS.builds),
		repository.listItems(LISTS.projects),
	]);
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
	};
}

export default function Home({ loaderData }: Route.ComponentProps) {
	const { lang, t } = useTexts();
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
			</div>
			<Kinds />
			{/* Keep search snippets about the site. Each entry has its own page. */}
			{/* A list with nothing yet is left out: the links above already invite to fill it. */}
			{SHOWN_LISTS.filter((key) => loaderData[key].length > 0).map((key) => (
				<section data-nosnippet="" className={key === "missing" ? "main-section" : undefined} key={key}>
					<h2>{t(`nav.${key}`)}</h2>
					<ItemList listed entries={loaderData[key].slice(0, SHOWN)} />
					{loaderData[key].length > SHOWN && <p><a href={pagePath(lang, key)}>{t(`home.all.${key}`)}</a></p>}
				</section>
			))}
			<ul className="aside">
				<li><a href={pagePath(lang, "changes")}>{t("nav.changes")}</a></li>
				<li><a href={feedPath(lang)}>{t("feed.link")}</a></li>
			</ul>
		</>
	);
}
