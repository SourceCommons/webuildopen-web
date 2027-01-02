import { StageIcon } from "./stage-icon";
import { type ItemRef, linkClass } from "~/lib/views/present";
import type { WritingLang } from "~/lib/domain/types";
import { Translated } from "./original";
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

function BuildStatus() {
	const { t } = useTexts();
	return <> <span className="tags">
		<span className="tag build-label"><StageIcon name="build" size={17} /> {t("stage.build")}</span>{" "}
		<span className="tag tag-build tone-build">{t("build.open_status")}</span>
	</span></>;
}

/** The page's title with its tags, and the picture of a person. */
export function ItemHeading({ item, picture, heading, original }: {
	item: ItemRef;
	heading?: Segment[] | null;
	picture?: string | null;
	/** The title before its translation. */
	original?: { title: string; from: WritingLang } | null;
}) {
	const title = heading ? <RichText segments={heading} tags={false} /> : item.title;
	return (
		<h1 className={picture ? "with-picture" : undefined}>
			{picture && <img src={picture} alt="" width="96" height="96" />}
			<span className={linkClass(item) && `tone-${linkClass(item)}`} lang={item.titleLang ?? undefined}>
				{original ? <Translated ofPage inline from={original.from} original={original.title}>{title}</Translated> : title}{item.verified && <Verified />}
			</span>
			{linkClass(item) === "build" ? <BuildStatus /> : <Tags {...item} />}
		</h1>
	);
}
