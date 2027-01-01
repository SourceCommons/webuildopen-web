import type { ReactNode } from "react";
import { Rich, useTexts, WebLink } from "~/components/shell";
import { JourneyGuide } from "~/components/journey";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { bothLangs, CONTACT, homePath, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { pageInfo } from "~/lib/views/page";
import type { Route } from "./+types/about";

export function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { origin } = getServices(context);
	return {
		page: pageInfo(lang, {
			title: t(lang, "nav.about"), description: t(lang, "about.what"),
			alternates: bothLangs((other) => pagePath(other, "about")),
			jsonLd: {
				"@context": "https://schema.org", "@type": "Organization", name: t(lang, "site.name"), alternateName: "webuildopen", url: origin,
				logo: `${origin}/icon-512.png`, email: CONTACT, description: t(lang, "about.what"),
				legalName: "Source Commons Inc.",
				address: { "@type": "PostalAddress", addressLocality: "Montréal", addressRegion: "QC", addressCountry: "CA" },
			},
		}),
	};
}

function Paragraphs({ text }: { text: string }) {
	return text.split("\n").map((paragraph) => <p key={paragraph}>{paragraph}</p>);
}

function Answer({ name, children }: { name: "tools" | "open" | "osi" | "reviews" | "reviewers" | "legend"; children?: ReactNode }) {
	const { t } = useTexts();
	return (
		<section>
			<h2>{t(`about.${name}_title`)}</h2>
			{children ?? (name !== "legend" && name !== "osi" && <Paragraphs text={t(`about.${name}`)} />)}
		</section>
	);
}

export default function About() {
	const { lang, t } = useTexts();
	const gestures = [
		{ key: "project", href: pagePath(lang, "add") },
		{ key: "missing", href: pagePath(lang, "add", { kind: "missing" }) },
		{ key: "resource", href: pagePath(lang, "add", { kind: "resource" }) },
		{ key: "community", href: pagePath(lang, "communities") },
	] as const;
	const legend = [
		{ key: "existing", href: pagePath(lang, "projects"), className: undefined },
		{ key: "missing", href: pagePath(lang, "missing"), className: "missing" },
		{ key: "build", href: pagePath(lang, "builds"), className: "build" },
	] as const;
	return (
		<>
			<h1 className="sentence">{t("about.title")}</h1>
			<p className="lead">{t("about.why")}</p>
			<p className="lead">{t("about.what")}</p>
			<p className="lead">{t("about.special")}</p>
			<ul className="gestures">
				{gestures.map(({ key, href }) => <li key={key}><a href={href}>{t(`about.do.${key}`)}</a></li>)}
			</ul>
			<section>
				<h2>{t("about.start_title")}</h2>
				<ol className="list">
					<li><Rich k="about.start_search" link={<a href={homePath(lang)}>{t("about.start_search_link")}</a>} /></li>
					<li><Rich k="about.start_join" link={<a href={pagePath(lang, "communities")}>{t("about.start_join_link")}</a>} /></li>
					<li><Rich k="about.start_choose" link={<a href={pagePath(lang, "missing")}>{t("about.start_choose_link")}</a>} /></li>
				</ol>
			</section>
			<section>
				<h2 id="journey">{t("about.journey_title")}</h2>
				<JourneyGuide />
				<div className="answers">
					<div><h3>{t("about.status_title")}</h3><p>{t("about.status")}</p></div>
					<div><h3>{t("about.closing_title")}</h3><p>{t("about.closing")}</p></div>
				</div>
			</section>
			<div className="answers">
				<Answer name="tools" />
				<Answer name="open" />
				<Answer name="osi"><p><Rich k="about.osi" link={<WebLink href="https://opensource.org/licenses">{t("about.osi_link")}</WebLink>} /></p></Answer>
				<Answer name="reviews" />
				<Answer name="reviewers" />
				<Answer name="legend">
					<dl className="legend">
						{legend.map(({ key, href, className }) => (
							<div key={key}>
								<dt><a href={href} className={className}>{t(`about.legend.${key}`)}</a></dt>
								<dd>{t(`about.legend.${key}_text`)}</dd>
							</div>
						))}
						<div><dt>@</dt><dd>{t("about.legend.mention_text")}</dd></div>
					</dl>
				</Answer>
			</div>
			<section>
				<h2>{t("about.who_title")}</h2>
				<p>{t("about.company")}<br />{t("about.number", { number: "1182342874" })}<br /><a href={`mailto:${CONTACT}`}>{CONTACT}</a></p>
			</section>
		</>
	);
}
