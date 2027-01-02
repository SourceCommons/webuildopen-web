import type { ReactNode } from "react";
import { EMPTY_STATS, isPeople, type MessageVotes, type Reaction, REACTIONS } from "~/lib/domain/types";
import { inLang, pagePath } from "~/lib/i18n/paths";
import { isEffort, type ItemRef, toneOf } from "~/lib/views/present";
import { Share } from "./share";
import { CsrfField, useShell, useTexts } from "./shell";

/** The drawing of a reaction, filled once it is one's own. live.js follows the same names. */
const drawing = (name: string, mine: boolean) => `/reactions/${name}${mine ? "-on" : ""}.svg`;

function ReactionForm({ id, next, label, target, value, children }: {
	id: string; next: string; label?: string; target: "item" | "message"; value: string; children: ReactNode;
}) {
	const { t } = useTexts();
	if (!useShell()?.user) return <div className="feedback" id={id} role={label ? "group" : undefined} aria-label={label}>{children}</div>;
	return (
		<form id={id} className="feedback" method="post" action="/actions/react" aria-label={label} data-error={t("reaction.failed")}>
			<CsrfField />
			<input type="hidden" name={target} value={value} />
			<input type="hidden" name="next" value={next} />
			{children}
			<span role="status" />
		</form>
	);
}

function Choice({ choice, selected, total, name, next, width, height = width, request }: {
	choice: Reaction | "up"; selected: boolean; total: number; name: string; next: string; width: number; height?: number;
	/** The colour of the request it supports. */
	request?: string;
}) {
	const { t } = useTexts();
	const key = choice === "up" ? "like" : choice;
	const content = <>
		{request ? <span className="request-up" role="img" aria-label={name} />
			: <img src={drawing(choice, selected)} width={width} height={height} alt={name} />}
		<b>{total || ""}</b>
	</>;
	return useShell()?.user ? (
		<button className={request} name="choice" value={selected ? "remove" : key}
			data-choice={key} aria-pressed={selected} title={choice === "up" ? name : undefined}>{content}</button>
	) : (
		<a className={request} data-choice={key} title={t("reaction.sign_in", { name })}
			href={pagePath("signIn", { next })}>{content}</a>
	);
}

export function CommentUp({ message, votes }: { message: string; votes: MessageVotes }) {
	const { t } = useTexts();
	const id = `comment-up-${message}`;
	const next = `${useShell()?.here ?? "/"}#${id}`;
	const label = t("reaction.comment");
	return (
		<ReactionForm id={id} next={next} target="message" value={message}>
			<Choice choice="up" selected={votes.mine} total={votes.total} width={23} height={19} name={label} next={next} />
		</ReactionForm>
	);
}

export function Feedback({ item, detail = false, views = detail, manage = false }: {
	item: ItemRef; detail?: boolean; views?: boolean; manage?: boolean;
}) {
	const { t, lang, plural } = useTexts();
	const shell = useShell();
	const profile = isPeople(item.type);
	if (profile && !detail) return null;
	const stats = item.stats ?? EMPTY_STATS;
	const total = REACTIONS.reduce((sum, key) => sum + stats[key], 0);
	const id = `reactions-${item.id}`;
	const next = `${shell?.here ?? item.href}#${id}`;
	const label = t("reaction.group", { title: item.title });
	const iconSize = detail ? 22 : 20;
	// A request or a group build has one vote. Keep previous reactions counted and removable.
	const controls = (
		<>
			{isEffort(item) ? (
				<Choice choice="up" request={`tone-${toneOf(item)}`} selected={!!stats.mine} total={total} width={29} height={24} name={t(item.type === "build" ? "reaction.up_build" : "reaction.up")} next={next} />
			) : (
				<details className="reactions">
					<summary>
						<span className="total-reactions">
							<img src={drawing(stats.mine ?? "like", !!stats.mine)} width={iconSize} height={iconSize} alt={t("reaction.open")} />
							<b>{total || ""}</b>
						</span>
						<span className="close-reactions" aria-label={t("reaction.close")} role="img">×</span>
					</summary>
					<div className="choices">{REACTIONS.map(key => (
						<Choice key={key} choice={key} selected={stats.mine === key} total={stats[key]} width={iconSize}
							name={t(`reaction.${key}`)} next={next} />
					))}</div>
				</details>
			)}
			{views && stats.visits > 0 && (
				<span className="visits">
					<img src="/reactions/eye.svg" width="18" height="18" alt="" />
					{plural("count.views", stats.visits)}
				</span>
			)}
		</>
	);
	return (
		<div className={detail ? "actions-row full" : "actions-row"}>
			<Share path={inLang(lang, item.href)} request={isEffort(item) ? `tone-${toneOf(item)}` : undefined} text={t(item.type === "build" ? "share.text.build" : item.stage === "request" ? "share.text.missing" : "share.text.item", { title: item.title })}
				badge={detail && manage && !profile ? { image: `/images/badge/${lang}/${item.id}`, title: item.title } : undefined}
				open={detail && shell?.flash === "published"} />
			{!profile && <ReactionForm id={id} next={next} label={label} target="item" value={item.id}>{controls}</ReactionForm>}
		</div>
	);
}
