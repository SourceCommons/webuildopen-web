import { EMPTY_STATS, isPeople, REACTIONS } from "~/lib/domain/types";
import { pagePath } from "~/lib/i18n/paths";
import type { ItemRef } from "~/lib/views/present";
import { Share } from "./share";
import { CsrfField, useShell, useTexts } from "./shell";

/** The drawing of a reaction, filled once it is one's own. live.js follows the same names. */
const drawing = (name: string, mine: boolean) => `/reactions/${name}${mine ? "-on" : ""}.svg`;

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
	// A request has one vote. Keep previous reactions counted and removable.
	const choice = (key: typeof REACTIONS[number], up = false) => {
		const selected = up ? !!stats.mine : stats.mine === key;
		const name = t(up ? "reaction.up" : `reaction.${key}`);
		const content = <>
			<img src={drawing(up ? "up" : key, selected)} width={up ? 29 : iconSize} height={up ? 24 : iconSize} alt={name} />
			<b>{(up ? total : stats[key]) || ""}</b>
		</>;
		return shell?.user ? (
			<button key={key} name="choice" value={selected ? "remove" : key}
				data-choice={key} aria-pressed={selected} title={up ? name : undefined}>{content}</button>
		) : (
			<a key={key} data-choice={key} title={t("reaction.sign_in", { name })}
				href={pagePath(lang, "signIn", { next })}>{content}</a>
		);
	};
	const controls = (
		<>
			{item.missing ? choice("like", true) : (
				<details className="reactions">
					<summary>
						<span className="total-reactions">
							<img src={drawing(stats.mine ?? "like", !!stats.mine)} width={iconSize} height={iconSize} alt={t("reaction.open")} />
							<b>{total || ""}</b>
						</span>
						<span className="close-reactions" aria-label={t("reaction.close")} role="img">×</span>
					</summary>
					<div className="choices">{REACTIONS.map(key => choice(key))}</div>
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
			<Share path={item.href} text={t(item.missing ? "share.text.missing" : "share.text.item", { title: item.title })}
				badge={detail && manage && !profile ? { image: `/images/badge/${lang}/${item.id}`, title: item.title } : undefined}
				open={detail && shell?.flash === "published"} />
			{!profile && (shell?.user ? (
				<form id={id} className="feedback" method="post" action="/actions/react" aria-label={label}
					data-error={t("reaction.failed")}>
					<CsrfField />
					<input type="hidden" name="item" value={item.id} />
					<input type="hidden" name="next" value={next} />
					{controls}
					<span role="status" />
				</form>
			) : <div className="feedback" id={id} role="group" aria-label={label}>{controls}</div>)}
		</div>
	);
}
