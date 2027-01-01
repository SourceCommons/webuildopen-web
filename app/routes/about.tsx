import { Rich, useTexts } from "~/components/shell";
import { ItemLink, Tags } from "~/components/items";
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

export default function About() {
	const { lang, t } = useTexts();
	const gestures = [
		{ key: "project", href: pagePath(lang, "add") },
		{ key: "missing", href: pagePath(lang, "add", { kind: "missing" }) },
		{ key: "resource", href: pagePath(lang, "add", { kind: "resource" }) },
		{ key: "community", href: pagePath(lang, "communities") },
	] as const;
	const example = (missing: boolean) => (
		<ItemLink
			item={{
				id: String(missing), href: pagePath(lang, missing ? "missing" : "resources"),
				title: t(missing ? "about.example_missing" : "about.example_existing"), titleLang: null,
				type: "data", missing,
			}}
		/>
	);
	return (
		<>
			<h1 className="sentence">{t("about.title")}</h1>
			<p className="lead">{t("about.why")}</p>
			<p className="lead">{t("about.what")}</p>
			<p className="lead">{t("about.special")}</p>
			<section>
				<h2>{t("about.do_title")}</h2>
				<ul className="gestures">
					{gestures.map(({ key, href }) => (
						<li key={key}>
							<h3><a href={href}>{t(`about.do.${key}`)}</a></h3>
							<p>{t(`about.do.${key}_text`)}</p>
						</li>
					))}
				</ul>
			</section>
			<section>
				<h2 id="journey">{t("about.journey_title")}</h2>
				<JourneyGuide />
				<Paragraphs text={t("about.journey_who")} />
			</section>
			<section>
				<h2>{t("about.tools_title")}</h2>
				<Paragraphs text={t("about.tools")} />
			</section>
			<section>
				<h2>{t("about.start_title")}</h2>
				<ol className="list">
					<li><Rich k="about.start_search" link={<a href={homePath(lang)}>{t("about.start_search_link")}</a>} /></li>
					<li><Rich k="about.start_join" link={<a href={pagePath(lang, "communities")}>{t("about.start_join_link")}</a>} /></li>
					<li><Rich k="about.start_choose" link={<a href={pagePath(lang, "missing")}>{t("about.start_choose_link")}</a>} /></li>
				</ol>
			</section>
			<section>
				<h2>{t("about.reviews_title")}</h2>
				<Paragraphs text={t("about.reviews")} />
			</section>
			<section>
				<h2>{t("about.open_title")}</h2>
				<Paragraphs text={t("about.open")} />
			</section>
			<section>
				<h2>{t("about.how_title")}</h2>
				<ul className="list">
					<li>
						<Rich k="about.how_existing" link={example(false)} />
					</li>
					<li>
						<Rich k="about.how_missing" link={example(true)} tag={<Tags type="data" missing />} />
					</li>
					<li><Rich k="about.how_build" link={<ItemLink item={{
						id: "build", href: pagePath(lang, "builds"), title: t("about.example_missing"), titleLang: null, type: "code", missing: true, stage: "build",
					}} />} tag={<Tags type="code" missing stage="build" />} /></li>
					<li>{t("about.how_built")}</li>
					<li>{t("about.how_langs")}</li>
					<li>{t("about.keep")}</li>
					<li>{t("about.names")}</li>
				</ul>
			</section>
			<section>
				<h2>{t("about.who_title")}</h2>
				<p><Rich k="about.who" email={<a href={`mailto:${CONTACT}`}>{CONTACT}</a>} /></p>
			</section>
		</>
	);
}
