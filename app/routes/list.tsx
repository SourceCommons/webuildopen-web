import { ItemList } from "~/components/items";
import { useTexts } from "~/components/shell";
import { byVisits, type Sort, sorted, SORTS } from "~/lib/domain/search";
import { RESOURCE_TYPES, reusable, type ResourceType } from "~/lib/domain/types";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { pagePath, SEGMENTS } from "~/lib/i18n/paths";
import type { ItemFilter } from "~/lib/repository/types";
import { getServices } from "~/lib/services.server";
import { type ListKey, LISTS, type PastState, STATES, wasIn } from "~/lib/views/lists";
import { collection, pageInfo } from "~/lib/views/page";
import { peoplePictures } from "~/lib/views/pictures";
import { itemRef, listEntry } from "~/lib/views/present";
import { openRequests, saysWhere } from "~/lib/views/seeking";
import type { Route } from "./+types/list";

const WORKS_SHOWN = 3;
/** A shorter list is read at a glance: ordering it would only add a line. */
const SORTED_FROM = 6;

/** Which kind of item the "add" link of each list prepares. */
const ADD_KIND = { missing: "missing", builds: "build", projects: "project", standards: "standard" } as const;

/** What the address says of a filter and an order, without what a list does by itself. */
function query(type: string | null, sort: Sort, help = false, state?: PastState | null): Record<string, string> | undefined {
	const values = { ...(state && { state }), ...(type && { type }), ...(help && { help: "1" }), ...(sort !== "use" && { sort }) };
	return Object.keys(values).length > 0 ? values : undefined;
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const url = new URL(request.url);
	const segment = url.pathname.split("/")[1]?.replace(/\.data$/, "");
	const key = (Object.keys(LISTS) as ListKey[]).find((name) => SEGMENTS[name] === segment) ?? "missing";
	const { repository, origin } = getServices(context);

	const filter: ItemFilter = LISTS[key];
	const canFilter = key === "projects";
	const filters = url.searchParams.getAll("type").flatMap(value => value.split(","));
	const selected = RESOURCE_TYPES.filter(value => canFilter && filters.includes(value));
	const type = selected.join(",");
	const past: readonly PastState[] = key === "missing" || key === "builds" ? STATES[key] : [];
	const state = past.find((one) => one === url.searchParams.get("state")) ?? null;
	const former = new Map(await Promise.all(past.map(async (stage) =>
		[stage, (await repository.listItems({ stage })).filter(wasIn(key === "builds" ? "builds" : "missing"))] as const)));
	const items = (state && former.get(state)) ?? await repository.listItems(filter);
	const sort = (key !== "people" && SORTS.find((one) => one === url.searchParams.get("sort"))) || "use";
	const requests = key === "projects" ? await openRequests(repository, lang, items) : {};
	const contribute = key === "projects" ? items.filter(saysWhere).map((item) => item.id) : [];
	const helped = items.filter(saysWhere);
	const help = key === "projects" && url.searchParams.get("help") === "1";
	const shown = sorted((help ? helped : items).filter((item) => !type || selected.some(value => reusable(item).includes(value))), sort);

	// People are described by what they look after.
	const maintained =
		key === "people" ? (await repository.linksOf(items.map((item) => item.id))).filter((link) => link.verb === "maintained_by") : [];
	const works = await repository.getItems(maintained.map((link) => link.from));
	const byPerson = Map.groupBy(maintained, (link) => link.to);

	const title = (help ? t(lang, "list.help.title") : t(lang, `nav.${key}`)) + (state ? ` · ${t(lang, `list.state.${state}`)}` : "") + (type ? ` · ${selected.map(value => t(lang, `type.${value}`)).join(", ")}` : "");
	return {
		page: pageInfo(lang, {
			title, headTitle: type || help || state ? undefined : t(lang, `list.${key}.head`),
			description: (type || help || state ? `${title}. ` : "") + t(lang, `list.${key}.intro`),
			jsonLd: collection(origin, title, shown.map(item => itemRef(lang, item))),
			noindex: !shown.length || (help && helped.length === items.length) || sort !== "use" || state === "closed",
			path: pagePath(key, query(type, sort, help, state)),
		}),
		key, state,
		hasStandards: key === "projects" && (await repository.listItems(LISTS.standards)).length > 0,
		states: past.filter((one) => one === state || former.get(one)?.length),
		requests, contribute, help, canHelp: canFilter,
		type, selected, sort, sortable: key !== "people" && (canFilter ? items : shown).length >= SORTED_FROM,
		entries: shown.map((item) => listEntry(lang, item)),
		pictures: await peoplePictures(repository, items),
		maintained: Object.fromEntries(
			[...byPerson].map(([person, links]) => {
				const ranked = byVisits(links.flatMap((link) => works.get(link.from) ?? []));
				const top = ranked.slice(0, WORKS_SHOWN).map((work) => itemRef(lang, work));
				return [person, { top, remaining: ranked.length - top.length }];
			}),
		),
	};
}

export default function List({ loaderData }: Route.ComponentProps) {
	const { t } = useTexts();
	const { hasStandards, key, type, selected, entries, pictures, maintained, requests, contribute, help, canHelp, sort, sortable, state, states } = loaderData;
	const kind = key === "people" ? null : ADD_KIND[key];
	const toggle = (value: ResourceType) => RESOURCE_TYPES.filter(one => selected.includes(one) !== (one === value)).join(",");
	return (
		<>
			<div className="page-head">
				<h1 className={key === "builds" ? "build-title" : undefined}>{t(`nav.${key}`)}</h1>
				{kind && (
					<a className="button primary" href={pagePath("add", { kind, ...(selected.length === 1 ? { type } : {}) })}>
						{t(`add.link.${kind}`)}
					</a>
				)}
			</div>
			{key !== "people" && <p className="tagline">{t(`kind.${key}`)}</p>}
			<div className="filter-row">
			{states.length > 0 && (
				<nav className="filters" aria-label={t("list.filter_state")}>
					<ul>
						{[null, ...states].map((value) => (
							<li key={value}>
								<a href={pagePath(key, query(null, sort, false, value))} aria-current={value === state ? "true" : undefined}>
									{t(`list.state.${value ?? "open"}`)}
								</a>
							</li>
						))}
					</ul>
				</nav>
			)}
			{canHelp && <>
				<nav className="categories" aria-label={t("list.filter")}>
					<span>{t("facts.offers")}</span>
					{RESOURCE_TYPES.map(value => (
						<a className={`category ${value}`} key={value} href={pagePath(key, query(toggle(value), sort, help))}
							aria-current={selected.includes(value) || undefined}>{t(`type.${value}`)}</a>
					))}
				</nav>
				<nav className="contribution-filter" aria-label={t("list.filter_help")}>
					<a href={pagePath(key, query(type, sort, !help))} aria-current={help || undefined}>{t("list.help")}</a>
				</nav>
			</>}
			{sortable && (
				<nav className="filters" aria-label={t("list.sort")}>
					<ul>
						<li>{t("list.sort")}</li>
						{SORTS.map((value) => (
							<li key={value}>
								<a href={pagePath(key, query(type, value, help, state))} aria-current={value === sort ? "true" : undefined}>{t(`list.sort.${value}`)}</a>
							</li>
						))}
					</ul>
				</nav>
			)}
			</div>
			{entries.length === 0 && <p className="empty">{t(help ? "list.empty.help" : state ? "list.empty.state" : `list.empty.${key}`)}</p>}
			<ItemList listed views={sort === "views"} entries={entries} requests={requests} contribute={contribute} maintained={maintained} pictures={pictures} />
			{key === "builds" && <div className="rate-links">
				{(["prompts", "reviews"] as const).map((page) => <section key={page}>
					<h2><a href={pagePath(page)}>{t(page === "prompts" ? "rate.prompts.title" : "rate.projects.title")}</a></h2>
					<p className="meta">{t(page === "prompts" ? "rate.prompts.lead" : "rate.projects.lead")}</p>
				</section>)}
			</div>}
			{key === "projects" && hasStandards && <p><a href={pagePath("standards")}>{t("list.see_standards")}</a></p>}
		</>
	);
}
