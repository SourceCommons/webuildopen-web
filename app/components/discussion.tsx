import type { ReactNode } from "react";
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
import { OriginalSwitch, Translated } from "./original";
import { VerifiedDomain } from "./reviews";
import { CsrfField, useShell, useTexts } from "./shell";

export interface MessageView {
	parentId?: string;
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
	/** One's own, or any message for a superadmin. */
	canDelete?: boolean;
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

export function MessageItem({ message, canReport, limit, revision, isReview, order, replyHref, children }: {
	order?: number; replyHref?: string; children?: ReactNode;
	message: MessageView; canReport: boolean; limit: number; revision?: ItemActionResult;
	/** Deleting a review also takes the use back. */
	isReview?: boolean;
}) {
	const { lang, t } = useTexts();
	return (
		<li id={`message-${message.id}`} data-order={order} data-votes={message.votes?.total}>
			<div className="message-head">
				{message.picture && <img src={message.picture} alt="" width="32" height="32" loading="lazy" />}
				<b>{message.authorHref ? <a href={message.authorHref}>{message.author}</a> : message.author}{message.verified && <Verified />}</b>{" "}
				{message.domain && <VerifiedDomain domain={message.domain} />}
				<time className="meta" dateTime={message.at}>
					{formatDate(lang, message.at)}{message.edited && ` · ${t("discussion.edited")}`}
				</time>
			</div>
			{message.state === "translated" && message.original ? <>
				<Translated from={message.from} original={<Markdown value={message.original} names={message.names} />}>
					<Markdown value={message.text} names={message.names} />
				</Translated>
				<OriginalSwitch from={message.from} provenance={message.provenance} />
			</> : (
				<div lang={message.lang === lang ? undefined : message.lang}>
					<Markdown value={message.text} names={message.names} />
				</div>
			)}
			<div className="meta message-foot">
				{!isReview && message.votes && <CommentUp message={message.id} votes={message.votes} />}
				{replyHref && <a className="reply-link" href={replyHref}>{t("discussion.reply")}</a>}
				{message.state === "pending" && (
					<span>
						{t("translation.written", { lang: languageName(lang, message.from) })}, {t("translation.pending")}
					</span>
				)}
				{message.reported && <span>{t("report.done")}</span>}
				{message.editableText !== null && (
					<EditMessage id={message.id} text={message.editableText} from={message.from} limit={limit} failed={revision} />
				)}
				{(message.isMine || (!isReview && message.canDelete)) && (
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
			{children}
		</li>
	);
}

interface Thread {
	root?: MessageView;
	order: number;
	replies: MessageView[];
}

// Both repositories give us messages in publication order. Replies never enter the vote sort.
function threadsOf(messages: MessageView[]) {
	const threads = new Map<string, Thread>();
	for (const [order, message] of messages.entries()) {
		const id = message.parentId ?? message.id;
		const thread: Thread = threads.get(id) ?? { order, replies: [] };
		if (message.parentId) thread.replies.push(message);
		else {
			thread.root = message;
			thread.order = order;
		}
		threads.set(id, thread);
	}
	return [...threads].toSorted(([, a], [, b]) =>
		(b.root?.votes?.total ?? 0) - (a.root?.votes?.total ?? 0) || a.order - b.order);
}

type Solution = { id: string; title: string; text: string } | null;

function ReplyForm({ here, parent, limit, failed, solution }: {
	here: string; parent?: MessageView; limit: number; failed?: ItemActionResult; solution?: Solution;
}) {
	const { lang, t } = useTexts();
	const id = parent ? `reply-${parent.id}` : "reply";
	const text = failed?.values.text ?? "";
	const initial = solution?.text && !text.split("\n").includes(solution.text) ? [text, solution.text].filter(Boolean).join("\n\n") : text;
	return (
		<form method="post" action={`${here}#${id}`} id={id} data-solution={solution?.text || undefined} data-discard={t("add.discard")} data-write={id} className="stack">
			<CsrfField />
			<input type="hidden" name="intent" value="reply" />
			{parent && <input type="hidden" name="parent" value={parent.id} />}
			{solution && <label className="choice">
				<input type="checkbox" name="solution" value={solution.id} defaultChecked={!failed || !!failed.values.solution} />
				<span>{t("solution.attach", { name: solution.title })}</span>
			</label>}
			<Field
				id={id + "-text"} mentions name="text" label={parent ? t("discussion.reply_to", { name: parent.author }) : t("discussion.label")}
				hint={t("discussion.hint")} rows={parent ? 3 : 4} maxLength={limit} required
				error={failed?.errors.text} defaultValue={initial}
			/>
			<details className="more" open={Boolean(failed?.values.lang && failed.values.lang !== "auto" && failed.values.lang !== lang)}>
				<summary>{t("form.language")}</summary>
				<LanguageField id={id + "-lang"} value={failed?.values.lang} />
			</details>
			<ErrorText error={failed?.errors.form} />
			{parent ? (
				<div className="row">
					<button>{t("discussion.send_reply")}</button>
					{failed?.values.draft && <input type="hidden" name="draft" value={failed.values.draft} />}
					<button name="discard" value="yes" formNoValidate className="as-link">{t("discussion.cancel")}</button>
				</div>
			) : <>
				<button>{t("discussion.button")}</button>
				<DiscardDraft id={failed?.values.draft} />
			</>}
		</form>
	);
}

export function Discussion({
	messages, here, limit, failed, reportError, readOnly, revision, solution, replyTo,
}: {
	messages: MessageView[];
	here: string;
	limit: number;
	failed?: ItemActionResult;
	reportError?: FormError;
	readOnly: boolean;
	solution: Solution;
	replyTo: string | null;
	revision?: ItemActionResult;
}) {
	const { t } = useTexts();
	const signedIn = Boolean(useShell()?.user);
	const target = replyTo || failed?.values.parent;
	const threads = threadsOf(messages);
	const common = { canReport: signedIn, limit, revision };
	return (
		<section aria-labelledby="discussion">
			<h2 id="discussion">{t(readOnly ? "discussion.legacy" : "discussion.title")}</h2>
			<ErrorText error={reportError} />
			{threads.length ? (
				<ol className="messages threads">
					{threads.map(([id, { root, replies, order }]) => {
						const writing = !readOnly && target === id && root;
						const branch = (replies.length > 0 || writing) && (
							<div className="thread-branch">
								{replies.length > 0 && (
									<ol className="messages replies">
										{replies.map(message => <MessageItem key={message.id} message={message} {...common} />)}
									</ol>
								)}
								{writing && <ReplyForm here={here} parent={root} limit={limit} failed={failed?.values.parent === id ? failed : undefined} />}
							</div>
						);
						return root ? (
							<MessageItem key={id} message={root} order={order} {...common}
								replyHref={readOnly ? undefined : `${here}?replyTo=${id}#reply-${id}-text`}>
								{branch}
							</MessageItem>
						) : (
							<li key={id} data-order={order} data-votes="0">
								<p className="meta">{t("discussion.unavailable")}</p>
								{branch}
							</li>
						);
					})}
				</ol>
			) : <p>{t("discussion.empty")}</p>}
			{!readOnly && target && !threads.some(([id, thread]) => id === target && thread.root) && (
				<form method="post" className="stack" id={`reply-${target}`}>
					<CsrfField />
					<input type="hidden" name="intent" value="reply" />
					<input type="hidden" name="parent" value={target} />
					<p role="alert">{t("discussion.lost_parent")}</p>
					{failed?.values.text && <p>{failed.values.text}</p>}
					<DiscardDraft id={failed?.values.draft} />
				</form>
			)}
			{!readOnly && <ReplyForm here={here} limit={limit} failed={failed?.values.parent ? undefined : failed} solution={solution} />}
		</section>
	);
}
