import type { ItemRef } from "~/lib/views/present";
import { useShell, useTexts } from "./shell";
import type { Segment } from "~/lib/views/rich-text";
import { Tags, Verified, RichText } from "./items";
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
	const { lang, t } = useTexts();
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
							href={user ? tabs.edit : pagePath(lang, "signIn", { next: tabs.edit })}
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

/** The page's title with its tags, and the picture of a person. */
export function ItemHeading({ item, picture, heading }: { item: ItemRef; heading?: Segment[] | null; picture?: string | null }) {
	return (
		<h1 className={picture ? "with-picture" : undefined}>
			{picture && <img src={picture} alt="" width="96" height="96" />}
			<span className={item.missing ? "tone-missing" : undefined} lang={item.titleLang ?? undefined}>
				{heading ? <RichText segments={heading} seen={new Set(heading.flatMap(s => s.kind === 'item' ? s.ref.id : []))} /> : item.title}{item.verified && <Verified />}
			</span>
			<Tags type={item.type} missing={item.missing} />
		</h1>
	);
}
