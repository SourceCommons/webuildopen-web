import { index, type RouteConfig, route } from "@react-router/dev/routes";
import { ITEM_SEGMENTS, SEGMENTS } from "./lib/i18n/paths";

const page = (path: string, name: string) => route(path, `routes/${name}.tsx`, { id: name });
const list = (key: "missing" | "builds" | "projects" | "standards" | "people") =>
	route(SEGMENTS[key], "routes/list.tsx", { id: `list-${key}` });

/** One address per page, the same for everyone. */
export default [
	index("routes/home.tsx", { id: "home" }),
	list("missing"),
	list("builds"),
	list("projects"),
	list("standards"),
	list("people"),
	page(SEGMENTS.add, "add"),
	page(SEGMENTS.search, "search"),
	page(`${SEGMENTS.search}.md`, "search-text"),
	page(SEGMENTS.changes, "changes"),
	page(SEGMENTS.news, "news"),
	page(`${SEGMENTS.news}/messages`, "messages"),
	page(`${SEGMENTS.news}/drafts`, "drafts"),
	page(SEGMENTS.signIn, "sign-in"),
	page(SEGMENTS.about, "about"),
	page(SEGMENTS.roadmap, "roadmap"),
	...(["privacy", "terms"] as const).map((key) => route(SEGMENTS[key], "routes/legal.tsx", { id: key })),
	route("actions/mentions", "routes/mentions.tsx"),
	route("actions/projects", "routes/project-search.tsx"),
	route("actions/relations", "routes/relations.tsx"),
	route("actions/import", "routes/import.tsx"),
	route("actions/language", "routes/language.tsx"),
	route("actions/react", "routes/react.tsx"),
	route("actions/sign-out", "routes/sign-out.tsx"),
	route("actions/reset-demo", "routes/reset-demo.tsx"),
	route("auth/callback", "routes/auth-callback.tsx"),
	route("images/share/:lang/:id?", "routes/share.tsx"),
	route("images/badge/:lang/:id", "routes/badge.tsx"),
	route("images/drafts/:id/:revision", "routes/draft-image.ts"),
	route("images/experts/:id", "routes/expert-photo.ts"),
	route("images/builds/:id/:version", "routes/backdrop.ts"),
	route("images/:id/:version", "routes/item-image.tsx"),
	route("photos/:id", "routes/photo.tsx"),
	route("robots.txt", "routes/robots.tsx"),
	route("sitemap.xml", "routes/sitemap.tsx"),
	route("llms.txt", "routes/llms.tsx"),
	route("speculation-rules.json", "routes/speculation-rules.tsx"),
	route("feed.atom", "routes/feed.tsx", { id: "feed" }),
	route("fr/*", "routes/former-address.tsx", { id: "former-fr" }),
	route("en/*", "routes/former-address.tsx", { id: "former-en" }),
	page(":slug", "item"),
	page(":slug/experts/:view", "experts"),
	page(":slug.md", "item-text"),
	page(`:slug/${ITEM_SEGMENTS.edit}`, "edit"),
	page(`:slug/${ITEM_SEGMENTS.manage}`, "manage"),
	// "history" is a topic too, and a page can be called "Tags": only its history gives way.
	page("tags/:tag", "tag"),
	page(`:slug/${ITEM_SEGMENTS.history}`, "history"),
	route("*", "routes/not-found.tsx", { id: "not-found" }),
] satisfies RouteConfig;
