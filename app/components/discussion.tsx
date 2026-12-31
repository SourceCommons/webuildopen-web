import { LIMITS } from "~/lib/domain/limits";
import type { MessageVotes, Provenance, WritingLang } from "~/lib/domain/types";
import type { FormError } from "~/lib/http/forms";
import { languageName, formatDate } from "~/lib/i18n/messages";
import type { ItemRef } from "~/lib/views/present";
import type { ItemActionResult } from "~/routes/item";
import { CommentUp } from "./feedback";
import { DiscardDraft, ErrorText, Field, LanguageField } from "./forms";
import { Verified } from "./items";
import { Markdown } from "./markdown";
import { Original } from "./original";
import { VerifiedDomain } from "./reviews";
import { CsrfField, useShell, useTexts } from "./shell";

export interface MessageView {
	id: string;
	at: string;
	author: string;
	verified?: boolean;
	/** The domain of a confirmed email, next to a review. */
	domain?: string | null;
	picture: string | null;
	authorHref: string | null;
	lang: WritingLang;
	state: "original" | "translated" | "pending";
	from: WritingLang;
	provenance: Provenance | null;
	text: string;
	original: string | null;
	names?: (readonly [string, ItemRef])[];
	votes?: MessageVotes;
	reported: boolean;
	isMine: boolean;
	edited?: boolean;
	editableText: string | null;
}

export function EditMessage({ id, text, from, limit, failed }: {
	id: string; text: string; from: WritingLang; limit: number; failed?: ItemActionResult;
}) {
	const { t } = useTexts();
	const error = failed?.values.message === id ? failed : undefined;
	return (
		<details className="report" open={Boolean(error)}>
			<summary><span className="link-like">{t("discussion.edit")}</span></summary>
			<form method="post" className="stack">
				<CsrfField />
				<input type="hidden" name="intent" value="revise" />
				<input type="hidden" name="message" value={id} />
				<Field id={`edit-${id}`} mentions name="text" label={t("discussion.revision")} rows={4} maxLength={limit}
					required error={error?.errors.text} defaultValue={error?.values.text ?? text} />
				<LanguageField id={`language-${id}`} value={error?.values.lang ?? (from === "fr" || from === "en" ? "auto" : from)} />
				<button>{t("discussion.save")}</button>
			</form>
		</details>
	);
}

export function MessageItem({ message, canReport, limit, revision, isReview }: {
	message: MessageView; canReport: boolean; limit: number; revision?: ItemActionResult;
	/** Deleting a review also takes the use back. */
	isReview?: boolean;
}) {
	const { lang, t } = useTexts();
	return (
		<li id={`message-${message.id}`}>
			<div className="message-head">
				{message.picture && <img src={message.picture} alt="" width="32" height="32" loading="lazy" />}
				<b>{message.authorHref ? <a href={message.authorHref}>{message.author}</a> : message.author}{message.verified && <Verified />}</b>{" "}
				{message.domain && <VerifiedDomain domain={message.domain} />}
				<time className="meta" dateTime={message.at}>
					{formatDate(lang, message.at)}{message.edited && ` · ${t("discussion.edited")}`}
				</time>
			</div>
			<div lang={message.lang === lang ? undefined : message.lang}>
				<Markdown value={message.text} names={message.names} />
			</div>
			<div className="meta message-foot">
				{!isReview && message.votes && <CommentUp message={message.id} votes={message.votes} />}
				{message.state === "pending" && (
					<span>
						{t("translation.written", { lang: languageName(lang, message.from) })}, {t("translation.pending")}
					</span>
				)}
				{message.state === "translated" && message.original && (
					<Original from={message.from} provenance={message.provenance}>
						<Markdown value={message.original} names={message.names} />
					</Original>
				)}
				{message.reported && <span>{t("report.done")}</span>}
				{message.editableText !== null && (
					<EditMessage id={message.id} text={message.editableText} from={message.from} limit={limit} failed={revision} />
				)}
				{message.isMine && (
					<details className="report">
						<summary>
							<span className="link-like">{t("discussion.delete_open")}</span>
						</summary>
						<form method="post" className="action">
							<CsrfField />
							<input type="hidden" name="intent" value={isReview ? "withdraw" : "unsay"} />
							<input type="hidden" name="message" value={message.id} />
							<button>{t(isReview ? "review.delete_button" : "discussion.delete_button")}</button>
						</form>
					</details>
				)}
				{canReport && !message.isMine && !message.reported && (
					<details className="report">
						<summary>
							<span className="link-like">{t("report.open")}</span>
						</summary>
						<form method="post" className="stack">
							<CsrfField />
							<input type="hidden" name="intent" value="report" />
							<input type="hidden" name="message" value={message.id} />
							<Field id={`reason-${message.id}`} name="reason" rows={2}
								label={t("report.reason")} maxLength={LIMITS.reportReason} />
							<button>{t("report.button")}</button>
						</form>
					</details>
				)}
			</div>
		</li>
	);
}

export function Discussion({
	messages, here, limit, failed, reportError, readOnly, revision, solution,
}: {
	messages: MessageView[];
	here: string;
	limit: number;
	failed?: ItemActionResult;
	reportError?: FormError;
	readOnly: boolean;
	solution: string | null;
	revision?: ItemActionResult;
}) {
	const { lang, t } = useTexts();
	const signedIn = Boolean(useShell()?.user);
	const text = failed?.values.text ?? "";
	const initial = solution && !text.split("\n").includes(solution) ? [text, solution].filter(Boolean).join("\n\n") : text;
	return (
		<section aria-labelledby="discussion">
			<h2 id="discussion">{t(readOnly ? "discussion.legacy" : "discussion.title")}</h2>
			<ErrorText error={reportError} />
			{messages.length > 0 ? (
				<ol className="messages">
					{messages.map((message) => (
						<MessageItem key={message.id} message={message} canReport={signedIn} limit={limit} revision={revision} />
					))}
				</ol>
			) : (
				<p>{t("discussion.empty")}</p>
			)}
			{!readOnly && (
				<form method="post" action={`${here}#reply`} id="reply" data-solution={solution || undefined} data-discard={t("add.discard")} data-write="reply" className="stack">
					<CsrfField />
					<input type="hidden" name="intent" value="reply" />
					<Field
						id="reply-text" mentions name="text" label={t("discussion.label")} hint={t("discussion.hint")}
						rows={4} maxLength={limit} required error={failed?.errors.text} defaultValue={initial}
					/>
					<details className="more" open={Boolean(failed?.values.lang && failed.values.lang !== "auto" && failed.values.lang !== lang)}>
						<summary>{t("form.language")}</summary>
						<LanguageField id="reply-lang" value={failed?.values.lang} />
					</details>
					<ErrorText error={failed?.errors.form} />
					<button>{t("discussion.button")}</button>
					<DiscardDraft id={failed?.values.draft} />
				</form>
			)}
		</section>
	);
}
