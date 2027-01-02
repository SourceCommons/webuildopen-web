import { EXAMPLES } from "~/content/examples";
import { drawingPath } from "~/lib/domain/drawings";
import { tagRefs } from "~/lib/domain/tags";
import { RatingCard, RatingSummary } from "./ratings";
import { TopicLabels, useTexts } from "./shell";

/** Two invented pages that fade at the bottom, so that people see what they will get. */
export function Examples({ kind }: { kind: "prompts" | "projects" }) {
	const { lang, t } = useTexts();
	return (
		<div className="examples" data-nosnippet="">
			{EXAMPLES[kind][lang].map((one) => (
				<article key={one.picture} className="example">
					<p className="example-mark">{t("rate.example")}</p>
					<img src={`/examples/${one.picture}.svg`} alt="" width="720" height="400" />
					<div className="example-head">
						<div>
							<p className="example-title">{one.title}{one.pro && <> <span className="pro-mark">Pro</span></>}</p>
							{one.summary && <p>{one.summary}</p>}
							<TopicLabels topics={tagRefs(lang, one.topics).map(({ id, name }) => ({ id, name }))} />
						</div>
					</div>
					{one.prompt && <div className="to-copy prompt-text">{one.prompt}</div>}
					{one.files && <ul className="file-list">{one.files.map((name) => <li key={name}>{name}</li>)}</ul>}
					<RatingSummary ratings={one.stars.map((stars) => ({ stars }))} />
					<ol className="messages">
						{one.reviews.map(({ name, drawing, field, stars, text }) => (
							<RatingCard key={name} stars={stars} author={{
								name, picture: drawingPath(drawing), href: null, verified: one.pro, expert: one.pro, fields: field ? [field] : [],
							}}><p>{text}</p></RatingCard>
						))}
					</ol>
				</article>
			))}
		</div>
	);
}
