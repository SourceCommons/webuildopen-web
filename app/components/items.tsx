import { Fragment, type ReactNode } from "react";
import { parseMention } from "~/lib/domain/mentions";
import type { Outcome, Stage } from "~/lib/domain/stages";
import type { ItemType } from "~/lib/domain/types";
import { displayUrl } from "~/lib/domain/urls";
import { evidenceText, type ItemRef, linkClass, type ListEntry, type Tally, toneOf } from "~/lib/views/present";
import type { Segment } from "~/lib/views/rich-text";
import { Markdown } from "./markdown";
import { Feedback } from "./feedback";
import { RatingLine } from "./prompts";
import { useLang, useTexts, WebLink } from "./shell";

/** One word after a name: the kind of page in a mixed list, or how a closed page ended. The colour repeats the word. */
export function Tags({ type, missing, stage, outcome, listed }: {
	type: ItemType;
	missing: boolean;
	stage?: Stage;
	outcome?: Outcome;
	/** In a list whose title already says the kind. */
	listed?: boolean;
}) {
	const { t } = useTexts();
	const tone = toneOf({ type, missing, stage });
	if (type === "person" || (listed && tone !== "closed")) return null;
	const word = tone === "closed" ? t(outcome ? `outcome.${outcome}` : "tag.closed") : t(`tag.${tone}`);
	return <>{" "}<span className="tags"><span className={`tag tone-${tone}`}>{word}</span></span></>;
}

export function Verified({ expert }: { expert?: boolean }) {
	const { t } = useTexts();
	return <span className="profile-marks">
		<span className="verified" role="img" aria-label={t("verified")} title={t("verified")} />
		{expert && <span className="expert-seal" role="img" aria-label={t("expert.badge")} title={t("expert.badge")} />}
	</span>;
}

/** Blue when the thing exists, red and dotted for a request, grey once closed. */
export function ItemLink({
	item, label, tags, listed, newTab,
}: {
	item: ItemRef;
	label?: string;
	tags?: boolean;
	listed?: boolean;
	/** Only next to a form, so that what was typed is not lost. */
	newTab?: boolean;
}) {
	return (
		<>
			<a
				href={item.href}
				className={linkClass(item)}
				lang={label ? undefined : (item.titleLang ?? undefined)}
				target={newTab ? "_blank" : undefined}
			>
				{label ?? item.title}
			</a>
			{item.verified && <Verified expert={!!item.expertise} />}
			{tags && <Tags {...item} listed={listed} />}
		</>
	);
}

/** "A, B and C", with the commas and the "and" of the reader's language. */
export function ItemSeries({ items, tags, more }: { items: ItemRef[]; tags?: boolean; more?: ReactNode }) {
	const lang = useLang();
	const links = items.map((item) => <ItemLink key={item.id} item={item} tags={tags} />);
	if (more) links.push(<Fragment key="more">{more}</Fragment>);
	const parts = new Intl.ListFormat(lang).formatToParts(links.map((_, index) => String(index)));
	return parts.map((part, index) => part.type === "element"
		? links[Number(part.value)]
		: <Fragment key={`separator-${index}`}>{part.value}</Fragment>
	);
}

/** The number of projects that need it, in the middle of a sentence. */
export function NeededText({ value }: { value: number }) {
	const { t, plural } = useTexts();
	return <span className="meta">{value === 0 ? t("count.needed.none") : plural("count.needed", value)}</span>;
}

/** How many sections of a group build are done, in words. */
export function Progress({ done, closed, total }: Tally) {
	const { t, plural } = useTexts();
	return (
		<span className="progress">
			{plural("build.sections", total)}{done > 0 && <>, {done === total ? t("build.all_done") : plural("build.done", done)}</>}
			{closed > 0 && <>, {plural("build.closed", closed)}</>}
		</span>
	);
}

/** How many requests a project shows in a list. The others are on its page. */
const SOUGHT = 3;

/** One line per item: its name first, then what it is for, then its number. */
export function ItemList({
	entries, empty, listed, views, maintained = {}, requests = {}, contribute = [], pictures = {}, ratings = {},
}: {
	entries: ListEntry[];
	/** Said in place of a list that has nothing yet. */
	empty?: ReactNode;
	/** Every line is of the kind that the title of the list says. */
	listed?: boolean;
	/** In a list ordered by views, each line shows its own. */
	views?: boolean;
	/** What each person looks after, by the id of the person. */
	maintained?: Record<string, { top: ItemRef[]; remaining: number }>;
	/** What each project is looking for, by the id of the project. */
	requests?: Record<string, ItemRef[]>;
	/** Projects that say on their page where to contribute. */
	contribute?: string[];
	/** The picture of each person, by the id of their page. */
	pictures?: Record<string, string>;
	/** The reviews of each project that asked for some. */
	ratings?: Record<string, { count: number; average: number | null }>;
}) {
	const { lang, t, plural } = useTexts();
	if (entries.length === 0) return empty ? <p className="empty">{empty}</p> : null;
	return (
		<ul className="entries">
			{entries.map(({ ref, summary, summaryLang, pending, solutionCount, progress, evidence }) => {
				const works = maintained[ref.id];
				const sought = requests[ref.id] ?? [];
				const proof = evidenceText(lang, evidence);
				return (
					<li key={ref.id} className={pictures[ref.id] ? "with-picture" : undefined}>
						{pictures[ref.id] && <img src={pictures[ref.id]} alt="" width="88" height="88" loading="lazy" />}
						<div>
							<p className="entry-name">
								<ItemLink item={ref} tags listed={listed} />
							</p>
							<div className="entry-summary" lang={summaryLang ?? undefined}>
								<Markdown value={summary} />
							</div>
							{ratings[ref.id] && <p><RatingLine {...ratings[ref.id]!} /></p>}
							{pending && summary && <p className="meta">{t("translation.pending")}</p>}
							{progress && <p className="meta"><Progress {...progress} /></p>}
							{proof && <p className="meta">{proof}</p>}
							{sought.length > 0 && (
								<p className="meta">
									{t("list.seeks")}{" "}
									<ItemSeries items={sought.slice(0, SOUGHT)} more={sought.length > SOUGHT && (
										<a href={`${ref.href}#needs`}>{plural("count.more", sought.length - SOUGHT)}</a>
									)} />
								</p>
							)}
							{sought.length === 0 && contribute.includes(ref.id) && (
								<p className="meta"><a href={`${ref.href}#contribute`}>{t("field.help")}</a></p>
							)}
							<Feedback item={ref} views={views} />
							{works && works.top.length > 0 && (
								<p className="meta">
									{t("verb.maintained_by.in")}{" "}
									<ItemSeries items={works.top} more={works.remaining > 0 && (
										<a href={`${ref.href}#works`}>{plural("count.more", works.remaining)}</a>
									)} />
								</p>
							)}
						</div>
						{solutionCount !== null && <span className="need-count">
							<b>{solutionCount}</b> {plural("count.solutions", solutionCount).replace(String(solutionCount), "").trim()}
						</span>}
					</li>
				);
			})}
		</ul>
	);
}

export function NetworkIcon({ site }: { site: "X" | "GitHub" | "Hugging Face" }) {
	if (site === "Hugging Face") return null;
	return <img className="network-icon" src={`/providers/${site.toLowerCase()}.svg`} alt="" title={site} width="16" height="16" />;
}

/** An address given by someone: opened without endorsing it. */
export function ExternalLink({ href }: { href: string }) {
	const mention = parseMention(href);
	if (mention?.kind === "account") return (
		<WebLink href={href}><NetworkIcon site={mention.site} />{mention.name}</WebLink>
	);
	return (
		<WebLink href={href} className="address">
			{mention && <NetworkIcon site={mention.site} />}{displayUrl(href)}
		</WebLink>
	);
}

/** Keep the service name for posts and repositories. */
function MentionLink({ href }: { href: string }) {
	const { t } = useTexts();
	const mention = parseMention(href);
	if (!mention || mention.kind === "account") return <ExternalLink href={href} />;
	return (
		<WebLink href={href}>
			<NetworkIcon site={mention.site} />{t(mention.kind === "post" ? "mention.post" : "mention.on", { name: mention.name, site: mention.site })}
		</WebLink>
	);
}

/** Text written by someone. Tags follow the first mention of a page only. */
export function RichText({
	segments,
	bold,
	tags = true,
	seen = new Set<string>(),
}: {
	segments: Segment[];
	tags?: boolean;
	/** The page's own name, in bold the first time. */
	bold?: string;
	seen?: Set<string>;
}) {
	return segments.map((segment, index) => {
		const key = `${index}-${segment.kind}`;
		if (segment.kind === "url") return <MentionLink key={key} href={segment.href} />;
		if (segment.kind === "item") {
			const isFirst = !seen.has(segment.ref.id);
			seen.add(segment.ref.id);
			return <ItemLink key={key} item={segment.ref} label={segment.label} tags={tags && isFirst} />;
		}
		const start = bold && index === 0 ? segment.text.toLowerCase().indexOf(bold.toLowerCase()) : -1;
		if (!bold || start < 0 || start > 12) return <Fragment key={key}>{segment.text}</Fragment>;
		const end = start + bold.length;
		return (
			<Fragment key={key}>
				{segment.text.slice(0, start)}
				<b>{segment.text.slice(start, end)}</b>
				{segment.text.slice(end)}
			</Fragment>
		);
	});
}
