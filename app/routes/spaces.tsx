import { ItemSeries } from "~/components/items";
import { CommunityNames, useTexts } from "~/components/shell";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { bothLangs, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { collection, pageInfo } from "~/lib/views/page";
import { communityEntry } from "~/lib/views/present";
import type { Route } from "./+types/spaces";

/** Choose popular links from the most recent pages. */
const READ = 500;

export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, origin } = getServices(context);
	const [spaces, items] = await Promise.all([repository.spaces(), repository.listItems({ newest: READ })]);
	const communities = spaces.map(space => communityEntry(lang, space, items));
	return {
		page: pageInfo(lang, {
			title: t(lang, "nav.communities"), headTitle: t(lang, "list.spaces.head"), description: t(lang, "list.spaces.intro"),
			jsonLd: collection(origin, t(lang, "nav.communities"), communities.map(({ name, href }) => ({ title: name, href }))),
			alternates: bothLangs((other) => pagePath(other, "communities")),
		}),
		communities,
	};
}

export default function Spaces({ loaderData }: Route.ComponentProps) {
	const { lang, t } = useTexts();
	const { page, communities } = loaderData;
	const topics = communities.filter(({ active }) => !active);
	return (
		<>
			<h1>{page.title}</h1>
			<p className="tagline">{t("tagline.communities")}</p>
			<ul className="entries communities-list">
				{communities.filter(({ active }) => active).map(({ id, name, href, sentence, top }) => (
					<li key={id}>
						<div>
							<p className="entry-name"><a href={href}>{name}</a></p>
							{sentence && <p className="entry-summary">{sentence}</p>}
							{top.length > 0 && <p className={sentence ? "meta" : "entry-summary"}><ItemSeries items={top} /></p>}
						</div>
					</li>
				))}
			</ul>
			{topics.length > 0 && (
				<section>
					<h2>{t("spaces.topics")} <span className="meta">{t("spaces.topics_hint")}</span></h2>
					<CommunityNames communities={topics} />
				</section>
			)}
			<section>
				<h2>{t("spaces.start")}</h2>
				<form className="inline-form" action={pagePath(lang, "add")}>
					<label htmlFor="community">{t("spaces.start_label")}</label>
					<div className="row">
						<input id="community" name="community" maxLength={40} required autoComplete="off" />
						<button className="primary">{t("spaces.start_button")}</button>
					</div>
				</form>
			</section>
		</>
	);
}
