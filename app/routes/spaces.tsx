import { ItemSeries } from "~/components/items";
import { useTexts } from "~/components/shell";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { bothLangs, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { collection, pageInfo } from "~/lib/views/page";
import { communityEntry } from "~/lib/views/present";
import type { Route } from "./+types/spaces";

/** The newest pages describe each community. Past that number, count them in the database. */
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

const COUNTED = ["members", "requests", "projects", "resources"] as const;

export default function Spaces({ loaderData }: Route.ComponentProps) {
	const { lang, t, plural } = useTexts();
	const { page, communities } = loaderData;
	return (
		<>
			<h1>{page.title}</h1>
			<ul className="entries communities-list">
				{communities.map(({ id, name, href, sentence, counts, top }) => (
					<li key={id}>
						<div>
							<p className="entry-name"><a href={href}>{name}</a></p>
							{sentence && <p className="entry-summary">{sentence}</p>}
							{top.length > 0 && <p className={sentence ? "meta" : "entry-summary"}><ItemSeries items={top} /></p>}
							{COUNTED.some((key) => counts[key] > 0) && (
								<p className="meta">
									{COUNTED.filter((key) => counts[key] > 0).map((key) => plural(`count.${key}`, counts[key])).join(", ")}
								</p>
							)}
						</div>
					</li>
				))}
			</ul>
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
