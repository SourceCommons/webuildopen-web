import roadmap from "~/content/roadmap.json";
import { useTexts } from "~/components/shell";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { bothLangs, CONTACT, pagePath } from "~/lib/i18n/paths";
import { pageInfo } from "~/lib/views/page";
import type { Route } from "./+types/roadmap";

/** Moving a step only takes changing its state in the content file. */
const STATES = ["online", "building", "later"] as const;

export function loader({ request }: Route.LoaderArgs) {
	const lang = requestLang(request);
	return {
		page: pageInfo(lang, {
			title: t(lang, "nav.roadmap"), description: t(lang, "roadmap.lead"),
			alternates: bothLangs((other) => pagePath(other, "roadmap")),
		}),
		groups: STATES.map((state) => ({ state, steps: roadmap.filter((step) => step.state === state).map((step) => step[lang]) }))
			.filter((group) => group.steps.length > 0),
	};
}

export default function Roadmap({ loaderData }: Route.ComponentProps) {
	const { t } = useTexts();
	const { page, groups } = loaderData;
	return (
		<>
			<h1>{page.title}</h1>
			<p className="lead">{page.description}</p>
			{groups.map(({ state, steps }) => (
				<section className="roadmap" key={state}>
					<h2>{t(`roadmap.${state}`)}</h2>
					<ul className="gestures">
						{steps.map(({ title, text }) => (
							<li key={title}>
								<h3>{title}</h3>
								<p>{text}</p>
							</li>
						))}
					</ul>
				</section>
			))}
			<p>{t("roadmap.idea")} <a href={`mailto:${CONTACT}`}>{CONTACT}</a></p>
		</>
	);
}
