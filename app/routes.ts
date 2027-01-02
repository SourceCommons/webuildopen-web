import { index, type RouteConfig, type RouteConfigEntry, route } from "@react-router/dev/routes";
import { type Lang, LANGS } from "./lib/domain/types";
import { ITEM_SEGMENTS, MOVED, SEGMENTS } from "./lib/i18n/paths";

/** Each page is one module, mounted once per language with its own address. */
function pages(lang: Lang): RouteConfigEntry {
	const page = (path: string, name: string) =>
		route(path, `routes/${name}.tsx`, { id: `${lang}/${name}` });
	const list = (key: "missing" | "builds" | "projects" | "resources" | "standards" | "people") =>
		route(SEGMENTS[key][lang], "routes/list.tsx", { id: `${lang}/list-${key}` });

	return route(lang, "routes/lang.tsx", { id: lang }, [
		index("routes/home.tsx", { id: `${lang}/home` }),
		list("missing"),
		list("builds"),
		list("projects"),
		list("resources"),
		list("standards"),
		list("people"),
		page(SEGMENTS.communities[lang], "spaces"),
		page(`${lang === "fr" ? "espaces" : "spaces"}/:space`, "short-address"),
		route(`${SEGMENTS.communities[lang]}/:space`, "routes/short-address.tsx", { id: `${lang}/community-return` }),
		page(SEGMENTS.add[lang], "add"),
		page(SEGMENTS.search[lang], "search"),
		page("tags/:tag", "tag"),
		page(`${SEGMENTS.search[lang]}.md`, "search-text"),
		page(SEGMENTS.changes[lang], "changes"),
		page(SEGMENTS.news[lang], "news"),
		page(`${SEGMENTS.news[lang]}/messages`, "messages"),
		page(`${SEGMENTS.news[lang]}/${lang === "fr" ? "brouillons" : "drafts"}`, "drafts"),
		page(SEGMENTS.signIn[lang], "sign-in"),
		page(SEGMENTS.about[lang], "about"),
		page(SEGMENTS.roadmap[lang], "roadmap"),
		...(["privacy", "terms"] as const).map((key) =>
			route(SEGMENTS[key][lang], "routes/legal.tsx", { id: `${lang}/${key}` })),
		...Object.keys(MOVED[lang]).map((old) => route(old, "routes/moved.tsx", { id: `${lang}/moved-${old}` })),
		page(":slug", "item"),
		page(":slug.md", "item-text"),
		page(`:slug/${ITEM_SEGMENTS.history[lang]}`, "history"),
		page(`:slug/${ITEM_SEGMENTS.edit[lang]}`, "edit"),
		page(`:slug/${ITEM_SEGMENTS.manage[lang]}`, "manage"),
		page("*", "not-found"),
	]);
}

export default [
	index("routes/root-redirect.tsx"),
	...LANGS.map(pages),
	route(":lang/actions/mentions", "routes/mentions.tsx"),
	route(":lang/actions/tags", "routes/tag-search.tsx"),
	route(":lang/actions/projects", "routes/project-search.tsx"),
	route(":lang/actions/relations", "routes/relations.tsx"),
	route(":lang/actions/import", "routes/import.tsx"),
	route("actions/react", "routes/react.tsx"),
	route("actions/sign-out", "routes/sign-out.tsx"),
	route("actions/reset-demo", "routes/reset-demo.tsx"),
	route("auth/callback", "routes/auth-callback.tsx"),
	route("images/share/:lang/:id?", "routes/share.tsx"),
	route("images/badge/:lang/:id", "routes/badge.tsx"),
	route("images/drafts/:id/:revision", "routes/draft-image.ts"),
	route("images/communities/:id/:version", "routes/backdrop.ts"),
	route("images/:id/:version", "routes/item-image.tsx"),
	route("photos/:id", "routes/photo.tsx"),
	route("robots.txt", "routes/robots.tsx"),
	route("sitemap.xml", "routes/sitemap.tsx"),
	route("llms.txt", "routes/llms.tsx"),
	route("speculation-rules.json", "routes/speculation-rules.tsx"),
	route("feed.atom", "routes/feed.tsx", { id: "feed" }),
	route(":space.md", "routes/space-text.tsx"),
	route(":space.atom", "routes/feed.tsx", { id: "space-feed" }),
	route(":space", "routes/space.tsx"),
	route("*", "routes/not-found.tsx", { id: "not-found" }),
] satisfies RouteConfig;
