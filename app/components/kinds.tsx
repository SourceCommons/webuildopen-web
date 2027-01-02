import { type PageKey, pagePath } from "~/lib/i18n/paths";
import type { AddKind } from "~/lib/views/addition";
import { useTexts } from "./shell";
import { StageIcon } from "./stage-icon";

/** The three kinds of pages, in the order that a need goes through them. */
export const KINDS = [
	{ key: "missing", add: "missing", icon: "request", tone: "missing" },
	{ key: "builds", add: "build", icon: "build", tone: "build" },
	{ key: "projects", add: "project", icon: "live", tone: "project" },
] as const satisfies { key: PageKey; add: AddKind; icon: string; tone: string }[];

/** What the site holds, at a glance: each kind, what it is, and the gesture that adds one. */
export function Kinds({ level: Heading = "h2" }: { level?: "h2" | "h3" }) {
	const { lang, t } = useTexts();
	return (
		<ol className="kinds">
			{KINDS.map(({ key, add, icon, tone }) => (
				<li key={key} className={`tone-${tone}`}>
					<StageIcon name={icon} size={30} />
					<Heading><a href={pagePath(lang, key)}>{t(`nav.${key}`)}</a></Heading>
					<p>{t(`kind.${key}`)}</p>
					<p><a className="gesture" href={pagePath(lang, "add", { kind: add })}><StageIcon name="add" size={17} /> {t(`add.link.${add}`)}</a></p>
				</li>
			))}
		</ol>
	);
}
