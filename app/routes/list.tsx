import { ItemList } from "~/components/items";
import { Rich, useTexts } from "~/components/shell";
import { byVisits, type Sort, sorted, SORTS } from "~/lib/domain/search";
import { RESOURCE_TYPES, type ResourceType } from "~/lib/domain/types";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { bothLangs, pagePath, SEGMENTS } from "~/lib/i18n/paths";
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
const ADD_KIND = { missing: "missing", builds: "missing", projects: "project", resources: "resource", standards: "standard" } as const;

function parseType(value: string | null): ResourceType | null {
	return RESOURCE_TYPES.find((type) => type === value) ?? null;
}

/** What the address says of a filter and an order, without what a list does by itself. */
function query(type: ResourceType | null, sort: Sort, help = false, state?: PastState | null): Record<string, string> | undefined {
	const values = { ...(state && { state }), ...(type && { type }), ...(help && { help: "1" }), ...(sort !== "use" && { sort }) };
	return Object.keys(values).length > 0 ? values : undefined;
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const url = new URL(request.url);
	const segment = url.pathname.split("/")[2]?.replace(/\.data$/, "");
	const key = (Object.keys(LISTS) as ListKey[]).find((name) => SEGMENTS[name][lang] === segment) ?? "missing";
	const { repository, origin } = getServices(context);

	const filter: ItemFilter = LISTS[key];
	const canFilter = key === "missing" || key === "resources";
	const type = canFilter ? parseType(url.searchParams.get("type")) : null;
	const past: readonly PastState[] = key === "missing" || key === "builds" ? STATES[key] : [];
	const state = past.find((one) => one === url.searchParams.get("state")) ?? null;
	const former = new Map(await Promise.all(past.map(async (stage) =>
		[stage, (await repository.listItems({ stage })).filter(wasIn(key === "builds" ? "builds" : "missing"))] as const)));
	const items = (state && former.get(state)) ?? await repository.listItems(filter);
	const sort = (key !== "people" && SORTS.find((one) => one === url.searchParams.get("sort"))) || "use";
	const requests = key === "projects" ? await openRequests(repository, lang, items) : {};
	const contribute = key === "projects" ? items.filter(saysWhere).map((item) => item.id) : [];
	const helped = items.filter((item) => requests[item.id] || contribute.includes(item.id));
	const help = key === "projects" && url.searchParams.get("help") === "1";
	const shown = sorted(help ? helped : type ? items.filter((item) => item.type === type) : items, sort);

	// People are described by what they look after.
	const maintained =
		key === "people" ? (await repository.linksOf(items.map((item) => item.id))).filter((link) => link.verb === "maintained_by") : [];
	const works = await repository.getItems(maintained.map((link) => link.from));
	const byPerson = Map.groupBy(maintained, (link) => link.to);

	const title = help ? t(lang, "list.help.title") : t(lang, `nav.${key}`) + (state ? ` · ${t(lang, `list.state.${state}`)}` : "") + (type ? ` · ${t(lang, `type.${type}`)}` : "");
	return {
		page: pageInfo(lang, {
			title, headTitle: type || help || state ? undefined : t(lang, `list.${key}.head`),
			description: (type || help || state ? `${title}. ` : "") + t(lang, `list.${key}.intro`),
			jsonLd: collection(origin, title, shown.map(item => itemRef(lang, item))),
			noindex: !shown.length || (help && helped.length === items.length) || sort !== "use" || state === "closed",
			alternates: bothLangs((other) => pagePath(other, key, query(type, sort, help, state))),
		}),
		key, state,
		states: past.filter((one) => one === state || former.get(one)?.length),
		requests, contribute, help, canHelp: help || (helped.length > 0 && helped.length < items.length),
		type, sort, sortable: key !== "people" && shown.length >= SORTED_FROM,
		types: canFilter ? RESOURCE_TYPES.filter((name) => items.some((item) => item.type === name)) : [],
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
	const { lang, t } = useTexts();
	const { key, type, types, entries, pictures, maintained, requests, contribute, help, canHelp, sort, sortable, state, states } = loaderData;
	const kind = key === "people" ? null : ADD_KIND[key];
	const filterLink = (value: ResourceType | null) => (
		<a
			href={pagePath(lang, key, query(value, sort, false, state))}
			className={value ? `tag tone-${value}` : "tag"}
			aria-current={value === type ? "true" : undefined}
		>
			{value ? t(`tag.${value}`) : t("list.all")}
		</a>
	);
	return (
		<>
			<div className="page-head">
				<h1>{t(`nav.${key}`)}</h1>
				{kind && (
					<a className="button primary" href={pagePath(lang, "add", { kind, ...(type ? { type } : {}) })}>
						{t(`add.link.${kind}`)}
					</a>
				)}
			</div>
			{key === "missing" && <p className="tagline">{t("tagline.missing")}</p>}
			{states.length > 0 && (
				<nav className="filters" aria-label={t("list.filter_state")}>
					<ul>
						{[null, ...states].map((value) => (
							<li key={value}>
								<a href={pagePath(lang, key, query(null, sort, false, value))} aria-current={value === state ? "true" : undefined}>
									{t(`list.state.${value ?? "open"}`)}
								</a>
							</li>
						))}
					</ul>
				</nav>
			)}
			{(types.length > 1 || (type && entries.length === 0 && types.length > 0)) && (
				<nav className="filters types" aria-label={t("list.filter")}>
					<ul>
						<li>{filterLink(null)}</li>
						{types.map((value) => (
							<li key={value}>{filterLink(value)}</li>
						))}
					</ul>
				</nav>
			)}
			{canHelp && (
				<nav className="filters" aria-label={t("list.filter_help")}>
					<ul>
						{[false, true].map((value) => (
							<li key={String(value)}>
								<a href={pagePath(lang, key, query(null, sort, value))} aria-current={value === help ? "true" : undefined}>
									{t(value ? "list.help" : "list.help_all")}
								</a>
							</li>
						))}
					</ul>
				</nav>
			)}
			{sortable && (
				<nav className="filters" aria-label={t("list.sort")}>
					<ul>
						<li>{t("list.sort")}</li>
						{SORTS.map((value) => (
							<li key={value}>
								<a href={pagePath(lang, key, query(type, value, help, state))} aria-current={value === sort ? "true" : undefined}>{t(`list.sort.${value}`)}</a>
							</li>
						))}
					</ul>
				</nav>
			)}
			{entries.length === 0 && <p className="empty">{key === "builds" && !state
				? <Rich k="list.empty.builds" request={<a href={pagePath(lang, "missing")}>{t("tag.missing")}</a>} />
				: t(help ? "list.empty.help" : state ? "list.empty.state" : `list.empty.${key}`)}</p>}
			<ItemList listed views={sort === "views"} entries={entries} requests={requests} contribute={contribute} maintained={maintained} pictures={pictures} />
			{key === "resources" && <p><a href={pagePath(lang, "standards")}>{t("list.see_standards")}</a></p>}
		</>
	);
}
