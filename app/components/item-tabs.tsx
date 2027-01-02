import { StageIcon } from "./stage-icon";
import { type ItemRef, linkClass, toneOf } from "~/lib/views/present";
import { kindOf, type WritingLang } from "~/lib/domain/types";
import { Translated } from "./original";
import { useShell, useTexts } from "./shell";
import type { Segment } from "~/lib/views/rich-text";
import { Verified, RichText } from "./items";
import { KINDS } from "./kinds";
import { pagePath } from "~/lib/i18n/paths";

export interface TabsData {
	page: string;
	/** Null when this page belongs to someone else. */
	edit: string | null;
	history: string;
	manage: string | null;
	messageCount: number | null;
}

/** Only show the tabs this reader can use. */
export function ItemTabs({ tabs, current }: { tabs: TabsData; current: "page" | "edit" | "history" | "manage" }) {
	const { t } = useTexts();
	const user = useShell()?.user;
	const mark = (tab: typeof current) => (tab === current ? "page" : undefined);
	return (
		<nav className={tabs.manage ? "tabs with-management" : "tabs"} aria-label={t("tabs.label")}>
			<ul>
				<li>
					<a href={tabs.page} aria-current={mark("page")}>
						{t("tabs.page")}
					</a>
				</li>
				{tabs.messageCount !== null && (
					<li>
						<a href={`${tabs.page}#discussion`}>{tabs.messageCount ? t("tabs.discussion", { count: tabs.messageCount }) : t("discussion.title")}</a>
					</li>
				)}
				{tabs.edit && (
					<li>
						<a
							href={user ? tabs.edit : pagePath("signIn", { next: tabs.edit })}
							aria-current={mark("edit")}
						>
							{t("tabs.edit")}
						</a>
					</li>
				)}
				<li>
					<a href={tabs.history} aria-current={mark("history")}>
						{t("tabs.history")}
					</a>
				</li>
				{tabs.manage && <li><a href={tabs.manage} aria-current={mark("manage")}>{t("tabs.manage")}</a></li>}
			</ul>
		</nav>
	);
}

/** What kind of page this is, above its title: a link to the list of the others. */
function Kind({ item }: { item: ItemRef }) {
	const { t } = useTexts();
	const found = KINDS.find(({ tone }) => tone === kindOf({ type: item.type, isMissing: item.missing }));
	if (!found && item.type !== "standard") return null;
	return (
		<p className={`kind tone-${toneOf(item)}`}>
			{found ? <a href={pagePath(found.key)}><StageIcon name={found.icon} size={19} /> {t(`add.kind.${found.add}`)}</a>
				: <a href={pagePath("standards")}>{t("add.kind.standard")}</a>}
			{item.stage === "closed" && <> · {t(!item.outcome ? "stage.closed" : item.missing ? `kind.closed.${item.outcome}` : `outcome.${item.outcome}`)}</>}
		</p>
	);
}

/** The kind of a page, its title, and the picture of a person. */
export function ItemHeading({ item, picture, heading, original }: {
	item: ItemRef;
	heading?: Segment[] | null;
	picture?: string | null;
	/** The title before its translation. */
	original?: { title: string; from: WritingLang } | null;
}) {
	const {t} = useTexts();
	const title = heading ? <RichText segments={heading} tags={false} /> : item.title;
	return <>
		<Kind item={item} />
		<h1 className={picture ? "with-picture" : undefined}>
			{picture && <img src={picture} alt="" width="96" height="96" />}
			<span className={linkClass(item) && `tone-${linkClass(item)}`} lang={item.titleLang ?? undefined}>
				{original ? <Translated ofPage inline from={original.from} original={original.title}>{title}</Translated> : title}{item.verified && <Verified expert={!!item.expertise} />}
			</span>
		</h1>
		{!!item.expertise?.length && <ul className="expertise-tags" aria-label={t("expert.areas")}>
			{item.expertise.map(field=><li key={field}><span>{t("expert.area")}</span> {field}</li>)}
		</ul>}
	</>;
}
