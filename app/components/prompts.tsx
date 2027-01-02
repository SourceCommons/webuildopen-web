import type { ReactNode } from "react";
import type { PromptEntry } from "~/lib/views/ratings";
import { Stars } from "./ratings";
import { TopicLabels, useTexts } from "./shell";

/** How many people rated something, and what they gave. */
export function RatingLine({ count, average }: { count: number; average: number | null }) {
	const { t, plural } = useTexts();
	return (
		<span className="rating-line">
			{average !== null && <Stars value={average} size={16} />}
			<span className="meta">{count ? plural("rate.count", count) : t("rate.none_short")}</span>
		</span>
	);
}

/** One line per prompt: its title, how it starts, then its ratings. */
export function PromptList({ prompts, empty }: { prompts: PromptEntry[]; empty?: ReactNode }) {
	const { lang, t } = useTexts();
	if (!prompts.length) return empty ? <p className="empty">{empty}</p> : null;
	return (
		<ul className="entries prompt-list">
			{prompts.map((one) => (
				<li key={one.id}>
					<div>
						<p className="entry-name"><a href={one.href} lang={one.titleLang ?? undefined}>{one.title}</a></p>
						<p className="excerpt" lang={one.from === lang ? undefined : one.from}>{one.excerpt}</p>
						<p className="row prompt-facts">
							<RatingLine count={one.count} average={one.average} />
							<span className="meta">{one.private ? t("prompt.private") : t("prompt.by", { name: one.author.name })}</span>
						</p>
						{one.topics.length > 0 && <TopicLabels topics={one.topics} />}
					</div>
				</li>
			))}
		</ul>
	);
}
