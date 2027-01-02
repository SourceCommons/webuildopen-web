import en from "~/content/legal.en.json";
import fr from "~/content/legal.fr.json";
import { useTexts } from "~/components/shell";
import type { Lang } from "~/lib/domain/types";
import { requestLang } from "~/lib/http/lang";
import { formatDate } from "~/lib/i18n/messages";
import { bothLangs, CONTACT, pagePath, SEGMENTS } from "~/lib/i18n/paths";
import { pageInfo } from "~/lib/views/page";
import type { Route } from "./+types/legal";

const TEXTS = { fr, en } satisfies Record<Lang, unknown>;
/** To change with the texts. */
const UPDATED = { privacy: "2027-01-01", terms: "2026-12-30" };

/** The privacy page and the terms of use: same form, other words. */
export function loader({ request }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const key = new URL(request.url).pathname.startsWith(`/${lang}/${SEGMENTS.terms[lang]}`) ? "terms" : "privacy";
	const { title, summary, sections } = TEXTS[lang][key];
	return {
		page: pageInfo(lang, {
			title, description: summary, alternates: bothLangs((other) => pagePath(other, key)),
		}),
		sections, updated: UPDATED[key],
	};
}

/** The address of contact, wherever the text says {email}. */
function Words({ text }: { text: string }) {
	const [before, after] = text.split("{email}");
	if (after === undefined) return text;
	return (
		<>
			{before}
			<a href={`mailto:${CONTACT}`}>{CONTACT}</a>
			{after}
		</>
	);
}

export default function Legal({ loaderData }: Route.ComponentProps) {
	const { lang, t } = useTexts();
	const { page, sections, updated } = loaderData;
	return (
		<>
			<h1>{page.title}</h1>
			<p className="lead">{page.description}</p>
			<p className="meta">{t("legal.updated", { date: formatDate(lang, updated, new Date(0)) })}</p>
			{sections.map(({ title, text }) => (
				<section key={title}>
					<h2>{title}</h2>
					{text.map((paragraph) => (
						<p key={paragraph}>
							<Words text={paragraph} />
						</p>
					))}
				</section>
			))}
		</>
	);
}
