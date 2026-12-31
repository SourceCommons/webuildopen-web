import type { ItemRef } from "~/lib/views/present";
import { useTexts } from "./shell";

const PREVIEW = 3;

/** The same list works as a disclosure without scripts and as a dialog with them. */
export function MentionList({ kind, items }: { kind: "pages" | "discussions"; items: ItemRef[] }) {
	const { t } = useTexts();
	if (!items.length) return null;
	const title = t(`mention.${kind}`);
	const rows = items.map(item => {
		const type = item.missing ? "missing" : item.type;
		return <li key={item.id}>
			<a href={item.href}>
				<span className={item.missing ? "missing" : undefined} lang={item.titleLang ?? undefined}>{item.title}</span>
				<span className={`tag tone-${type}`}>{t(`tag.${type}`)}</span>
			</a>
		</li>;
	});
	return <section className="mention-list">
		<h2>{title}</h2>
		<ul>{rows.slice(0, PREVIEW)}</ul>
		{items.length > PREVIEW && <details data-close={t("image.close")}>
			<summary className="link-like">{t(kind === "pages" ? "mention.more" : "mention.all")} ({items.length})</summary>
			<ul>{rows.slice(PREVIEW)}</ul>
		</details>}
	</section>;
}
