import type { ReactNode } from "react";
import type { FormError } from "~/lib/http/forms";
import type { ItemActionResult } from "~/routes/item";
import { type MessageView, MessageItem } from "./discussion";
import { DiscardDraft, ErrorText, Field, LanguageField } from "./forms";
import { Verified } from "./items";
import { StageIcon } from "./stage-icon";
import { CsrfField, Rich, useLang, useTexts } from "./shell";

export interface ReviewsData {
	/** Uses that come with a review. */
	reviews: MessageView[];
	/** The others: only a name. */
	users: { id: string; name: string; href: string | null; verified: boolean; expert?: boolean; domain: string | null }[];
	/** Null for the people who look after the page. */
	mine: { declared: boolean; reviewed: boolean; domain: string | null; isShown: boolean } | null;
}

export function VerifiedDomain({ domain }: { domain: string }) {
	const { t } = useTexts();
	return <span className="meta">{t("review.domain", { domain })}</span>;
}

/** One hidden choice and its button. */
function Gesture({ intent, here, fields, children }: { intent: string; here: string; fields?: ReactNode; children: string }) {
	return (
		<form method="post" action={`${here}#reviews`}>
			<CsrfField />
			<input type="hidden" name="intent" value={intent} />
			{fields}
			<button className="as-link">{children}</button>
		</form>
	);
}

/** Next to the button that opens the project, then under the reviews once the use is said. */
export function ReviewForm({ here, mine, limit, failed }: {
	here: string; mine: NonNullable<ReviewsData["mine"]>; limit: number; failed?: ItemActionResult;
}) {
	const { t } = useTexts();
	const lang = useLang();
	const values = failed?.values;
	return (
		<details id={mine.declared ? "use" : undefined} className={mine.declared ? "more" : "use"} open={Boolean(failed)}>
			<summary className={mine.declared ? undefined : "gesture"}>{!mine.declared && <StageIcon name="use" size={17} />} {t(mine.declared ? "review.add" : "review.use.project")}</summary>
			<form method="post" action={`${here}#use`} data-discard={t("add.discard")} data-write="use" className="stack">
				<CsrfField />
				<input type="hidden" name="intent" value="use" />
				<Field
					id="review-text" mentions name="text" label={t(mine.declared ? "review.label_added" : "review.label")}
					rows={4} maxLength={limit} required={mine.declared} error={failed?.errors.text ?? failed?.errors.form} defaultValue={values?.text}
				/>
				{/* Once the use is said, the link below the list changes this choice. */}
				{!mine.declared && mine.domain && (
					<div>
						<label className="choice">
							<input type="checkbox" name="domain" value={mine.domain} defaultChecked={Boolean(values?.domain)} aria-describedby="review-domain" />
							{t("review.consent", { domain: mine.domain })}
						</label>
						<p className="hint" id="review-domain">{t("review.consent_hint")}</p>
					</div>
				)}
				<details className="more" open={Boolean(values?.lang && values.lang !== "auto" && values.lang !== lang)}>
					<summary>{t("form.language")}</summary>
					<LanguageField id="review-lang" value={values?.lang} />
				</details>
				<button>{t("review.button")}</button>
				<DiscardDraft id={failed?.values.draft} />
			</form>
		</details>
	);
}

/** Who uses this, and what they say of it. */
export function Reviews({ data, here, limit, signedIn, failed, revision, error, titled }: {
	/** Left out when the page already has a section of reviews. */
	titled: boolean;
	data: ReviewsData;
	here: string;
	limit: number;
	signedIn: boolean;
	failed?: ItemActionResult;
	revision?: ItemActionResult;
	error?: FormError;
}) {
	const { lang, t } = useTexts();
	const { reviews, users, mine } = data;
	const names = new Intl.ListFormat(lang).formatToParts(users.map((_, index) => String(index))).map((part, index) => {
		const user = part.type === "element" ? users[Number(part.value)] : undefined;
		if (!user) return part.value;
		return (
			<span key={`${user.id}-${index}`}>
				{user.href ? <a href={user.href}>{user.name}</a> : user.name}{user.verified && <Verified expert={user.expert} />}
				{user.domain && <> (<VerifiedDomain domain={user.domain} />)</>}
			</span>
		);
	});
	if (!reviews.length && !users.length && !mine?.declared && !error) return null;
	return (
		<section aria-labelledby="reviews" className="reviews">
			{titled && <h2 id="reviews">{t("review.title")}</h2>}
			<ErrorText error={error} />
			{reviews.length > 0 && (
				<ol className="messages">
					{reviews.map((message) => (
						<MessageItem key={message.id} message={message} canReport={signedIn} limit={limit} revision={revision} isReview />
					))}
				</ol>
			)}
			{users.length > 0 && <p><Rich k={reviews.length > 0 ? "review.users_too" : "review.users"} people={names} /></p>}
			{mine?.declared && !mine.reviewed && <ReviewForm here={here} mine={mine} limit={limit} failed={failed} />}
			{mine?.declared && (
				<div className="row meta">
					{mine.domain && (
						<Gesture intent="domain" here={here} fields={!mine.isShown && <input type="hidden" name="domain" value={mine.domain} />}>
							{t(mine.isShown ? "review.hide_domain" : "review.show_domain", { domain: mine.domain })}
						</Gesture>
					)}
					{!mine.reviewed && <Gesture intent="withdraw" here={here}>{t("review.withdraw")}</Gesture>}
				</div>
			)}
		</section>
	);
}
