import type { ReactNode } from "react";
import { tally } from "~/lib/domain/ratings";
import { formatNumber } from "~/lib/i18n/messages";
import { CONTACT } from "~/lib/i18n/paths";
import type { RatingView } from "~/lib/views/ratings";
import type { ItemActionResult } from "~/routes/item";
import { DiscardDraft, ErrorText, Field } from "./forms";
import { Verified } from "./items";
import { Markdown } from "./markdown";
import { OriginalSwitch, Translated } from "./original";
import { CsrfField, useShell, useTexts } from "./shell";

const STAR = "m12 2.6 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z";
const row = [0, 1, 2, 3, 4].map((place) => <path key={place} d={STAR} transform={`translate(${place * 26})`} />);

/** Five stars, filled up to the average. */
export function Stars({ value, size = 18 }: { value: number; size?: number }) {
	const { lang, t } = useTexts();
	// A whole star is 26 wide. What is past the average stays grey.
	const reach = Math.floor(value) * 26 + (value % 1) * 24;
	return (
		<svg className="stars" viewBox="0 0 128 24" height={size} width={size * 128 / 24} role="img" aria-label={t("rate.average", { average: formatNumber(lang, Math.round(value * 10) / 10) })}>
			<g className="stars-empty">{row}</g>
			{reach > 0 && <svg width={reach} height="24" viewBox={`0 0 ${reach} 24`}><g className="stars-full">{row}</g></svg>}
		</svg>
	);
}

/** The average in large, then how many people gave each number of stars. */
export function RatingSummary({ ratings }: { ratings: { stars: number | null }[] }) {
	const { lang, t, plural } = useTexts();
	const { average, bins } = tally(ratings);
	if (average === null) return null;
	const most = Math.max(...bins.map((bin) => bin.count));
	return (
		<div className="rating-summary">
			<div>
				<b className="rating-average">{new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(average)}</b>
				<Stars value={average} size={22} />
				<span className="meta">{plural("rate.count", ratings.length)}</span>
			</div>
			<ul className="rating-bins">
				{bins.map((bin) => (
					<li key={bin.stars} aria-label={t("rate.given", { stars: t("rate.average", { average: bin.stars }), count: bin.count })}>
						<span aria-hidden="true">{bin.stars}</span>
						<svg aria-hidden="true" viewBox="0 0 100 10" preserveAspectRatio="none">
							<rect className="stars-empty" width="100" height="10" /><rect className="stars-full" width={100 * bin.count / most} height="10" />
						</svg>
						<span aria-hidden="true">{bin.count}</span>
					</li>
				))}
			</ul>
		</div>
	);
}

/** One review: who, how many stars, and what they say. Also used by the invented examples. */
export function RatingCard({ id, stars, author, when, note, children, foot }: {
	id?: string; stars: number | null; when?: ReactNode; note?: ReactNode; children: ReactNode; foot?: ReactNode;
	author: Pick<RatingView["author"], "name" | "picture" | "href" | "verified" | "expert" | "fields">;
}) {
	return (
		<li id={id}>
			<div className="message-head">
				{author.picture && <img src={author.picture} alt="" width="32" height="32" loading="lazy" />}
				<b>{author.href ? <a href={author.href}>{author.name}</a> : author.name}{author.verified && <Verified expert={author.expert} />}</b>{" "}
				{author.fields.length > 0 && <span className="meta">{author.fields.join(", ")}</span>}
				{when}
			</div>
			{stars !== null && <Stars value={stars} />}
			{children}
			{note}
			{foot && <div className="meta message-foot">{foot}</div>}
		</li>
	);
}

function Gesture({ here, intent, rating, shown, children }: { here: string; intent: string; rating: string; shown?: "yes" | "no"; children: ReactNode }) {
	return (
		<form method="post" action={`${here}#reviews`}>
			<CsrfField />
			<input type="hidden" name="intent" value={intent} />
			<input type="hidden" name="rating" value={rating} />
			{shown && <input type="hidden" name="shown" value={shown} />}
			<button className="as-link">{children}</button>
		</form>
	);
}

/** The reviews of a prompt or a project, as this reader may see them. */
export function RatingList({ ratings, here, owner, ofPrompt }: {
	ratings: RatingView[]; here: string;
	/** A private prompt is then shown with the review. */
	ofPrompt?: boolean;
	/** Whoever asked decides who reads an expert review. */
	owner: boolean;
}) {
	const { date, lang, t } = useTexts();
	if (!ratings.length) return null;
	return (
		<ol className="messages">
			{ratings.map((one) => (
				<RatingCard key={one.id} id={`rating-${one.id}`} stars={one.stars} author={one.expert ? one.author : { ...one.author, fields: [] }}
					when={<time className="meta" dateTime={one.at}>{date(one.at)}{one.edited && ` · ${t("discussion.edited")}`}</time>}
					note={one.expert && <p className="meta">{t(one.shown ? "rate.shared" : "rate.private")}</p>}
					foot={<>
						{one.expert && owner && <Gesture here={here} intent="share_rating" rating={one.id} shown={one.shown ? "no" : "yes"}>{t(one.shown ? "rate.unshare" : ofPrompt ? "rate.share_prompt" : "rate.share")}</Gesture>}
						{one.canDelete && (
							<details className="report">
								<summary><span className="link-like">{t("discussion.delete_open")}</span></summary>
								<Gesture here={here} intent="unrate" rating={one.id}>{t("rate.delete")}</Gesture>
							</details>
						)}
						{!one.mine && <ReportLink path={`${here}#rating-${one.id}`} />}
					</>}>
					{one.text && <Translated from={one.from} original={one.original && <Markdown value={one.original} />}>
						<div lang={one.original || one.from === lang ? undefined : one.from}><Markdown value={one.text} /></div>
					</Translated>}
					{one.original && <OriginalSwitch from={one.from} provenance="automatic" />}
				</RatingCard>
			))}
		</ol>
	);
}

/** Writes to the team, with the address of what has to be read. */
export function ReportLink({ path }: { path: string }) {
	const { t } = useTexts();
	const address = (useShell()?.origin ?? "") + path;
	return <a href={`mailto:${CONTACT}?subject=${encodeURIComponent(`${t("rate.report")} ${address}`)}`}>{t("rate.report")}</a>;
}

/** What a guest wrote, when the account that they signed in with cannot publish it. */
export function BlockedRating({ here, draft, reason }: {
	here: string; draft: { draft?: string; stars?: string; text?: string }; reason: "error.rating.own" | "error.rating.closed";
}) {
	return (
		<form method="post" action={`${here}#rate`} id="rate" className="stack">
			<CsrfField />
			<input type="hidden" name="intent" value="rate" />
			<ErrorText error={{ key: reason }} />
			{draft.stars && <Stars value={Number(draft.stars)} />}
			<Markdown value={draft.text ?? ""} />
			<DiscardDraft id={draft.draft} />
		</form>
	);
}

/** Stars, a comment, or both. Writing again changes the same review. */
export function RatingForm({ here, limit, failed, mine, expert }: {
	here: string; limit: number; failed?: ItemActionResult; mine?: Pick<RatingView, "stars" | "text" | "original" | "expert">;
	/** What a verified expert is asked. */
	expert?: string | null;
}) {
	const { t } = useTexts();
	const values = failed?.values ?? (mine && { stars: String(mine.stars ?? ""), text: mine.original || mine.text });
	const error = failed?.errors.form ?? failed?.errors.stars;
	const form = (
		<form method="post" action={`${here}#rate`} id={mine ? undefined : "rate"} className="stack rate-form" data-write="rate" data-discard={t("add.discard")}>
			<CsrfField />
			<input type="hidden" name="intent" value="rate" />
			{(expert || mine?.expert) && <input type="hidden" name="expert" value="yes" />}
			<fieldset className="rating">
				<legend>{t("rate.stars")}</legend>
				{[1, 2, 3, 4, 5].map((stars) => (
					<label key={stars}>
						<input type="radio" name="stars" value={stars} defaultChecked={values?.stars === String(stars)}
							aria-label={t("rate.average", { average: stars })} aria-describedby={error && "rate-error"} />
						<span aria-hidden="true">★</span>
					</label>
				))}
			</fieldset>
			<Field id="rate-text" name="text" label={t("rate.comment")} rows={4} maxLength={limit} error={failed?.errors.text} defaultValue={values?.text} />
			<ErrorText id="rate-error" error={error} />
			<button>{t(mine ? "edit.button" : "review.button")}</button>
			<DiscardDraft id={failed?.values.draft} />
		</form>
	);
	return mine
		? <details className="more" id="rate" open={Boolean(failed)}><summary>{t("rate.edit")}</summary>{form}</details>
		: <><h3>{expert ?? t("rate.write")}</h3>{form}</>;
}
