import { Examples } from "~/components/examples";
import { ItemLink, ItemList } from "~/components/items";
import { ProOffer } from "~/components/pro";
import { PromptList } from "~/components/prompts";
import { CsrfField, useShell, useTexts } from "~/components/shell";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { pagePath, promptPath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { pageInfo } from "~/lib/views/page";
import { itemRef, listEntry } from "~/lib/views/present";
import { promptEntries } from "~/lib/views/ratings";
import type { Route } from "./+types/rate";

/** The same page twice: what it looks like, how to take part, then what waits for a review. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, user } = getServices(context);
	const kind = new URL(request.url).pathname.startsWith(pagePath("prompts")) ? "prompts" as const : "projects" as const;
	const prompts = kind === "prompts";
	const [listed, own, called, maintained, pro] = await Promise.all([
		prompts ? repository.ratings.prompts() : [],
		prompts && user ? repository.ratings.prompts({ own: true }) : [],
		prompts ? [] : repository.ratings.projects(),
		!prompts && user ? repository.maintainedItems() : [],
		user ? repository.ratings.pro.mine() : null,
	]);
	const projects = await repository.getItems(called.map(({ id }) => id));
	const entries = called.flatMap(({ id }) => projects.get(id) ?? []);
	return {
		page: pageInfo(lang, {
			title: t(lang, `rate.${kind}.title`), description: t(lang, `rate.${kind}.lead`), path: pagePath(prompts ? "prompts" : "reviews"),
		}),
		kind, joined: !!pro,
		prompts: await promptEntries(repository, lang, listed), own: await promptEntries(repository, lang, own),
		projects: entries.map((item) => listEntry(lang, item)),
		ratings: Object.fromEntries(called.map(({ id, count, average }) => [id, { count, average }])),
		mine: maintained.filter((one) => one.type === "project" && !one.isMissing)
			.map((one) => ({ ref: itemRef(lang, one), asked: called.some(({ id }) => id === one.id) })),
	};
}

export default function Rate({ loaderData }: Route.ComponentProps) {
	const { t } = useTexts();
	const user = useShell()?.user;
	const { page, kind, prompts, own, projects, ratings, mine, joined } = loaderData;
	const ofPrompts = kind === "prompts";
	return (
		<>
			<div className="page-head">
				<h1>{page.title}</h1>
				<a className="button primary" href={ofPrompts ? promptPath() : pagePath("add", { kind: "project", review: "1" })}>
					{t(ofPrompts ? "prompt.add" : "add.link.project")}
				</a>
			</div>
			<p className="tagline">{t(`rate.${kind}.lead`)}</p>
			{!ofPrompts && (user ? mine.length > 0 && <p><a href="#mine">{t("rate.projects.have")}</a></p>
				: <p><a href={pagePath("signIn", { next: pagePath("reviews") })}>{t("rate.projects.have")}</a></p>)}
			<Examples kind={kind} />
			<ProOffer kind={kind} joined={joined} />
			{mine.length > 0 && (
				<section>
					<h2 id="mine">{t("rate.projects.mine")}</h2>
					<ul className="list my-projects">
						{mine.map(({ ref, asked }) => (
							<li key={ref.id} className="row">
								<ItemLink item={ref} />
								{asked ? <a className="meta" href={`${ref.href}#reviews`}>{t("rate.asked")}</a> : (
									<form method="post" action={ref.href}>
										<CsrfField />
										<input type="hidden" name="wanted" value="yes" />
										<button name="intent" value="call_reviews">{t("rate.ask")}</button>
									</form>
								)}
							</li>
						))}
					</ul>
				</section>
			)}
			{own.length > 0 && <section><h2 id="mine">{t("rate.prompts.mine")}</h2><PromptList prompts={own} /></section>}
			{(ofPrompts ? prompts : projects).length > 0 && (
				<section>
					<h2 id="list">{t(`rate.${kind}.list`)}</h2>
					{ofPrompts ? <PromptList prompts={prompts} /> : <ItemList listed entries={projects} ratings={ratings} />}
				</section>
			)}
		</>
	);
}
