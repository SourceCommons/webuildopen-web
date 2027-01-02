import { Fragment, type ReactNode } from "react";
import { parseMention } from "~/lib/domain/mentions";
import type { Outcome, Stage } from "~/lib/domain/stages";
import type { ItemType } from "~/lib/domain/types";
import { displayUrl } from "~/lib/domain/urls";
import { evidenceText, type ItemRef, linkClass, type ListEntry, toneOf } from "~/lib/views/present";
import type { Segment } from "~/lib/views/rich-text";
import { Markdown } from "./markdown";
import { Feedback } from "./feedback";
import { useLang, useTexts, WebLink } from "./shell";

/**
 * Small tags after a name: where a request stands first, then the only type. The
 * colour says the type; it is filled when the thing exists, and only outlined when
 * it is still missing. The word always says it too. A person needs none.
 */
export function Tags({ type, missing, stage, outcome, offers = [], listed }: {
	type: ItemType;
	missing: boolean;
	stage?: Stage;
	outcome?: Outcome;
	/** What a project lets others reuse. */
	offers?: ItemType[];
	/** In a list of requests, projects or standards, whose title already says so. */
	listed?: boolean;
}) {
	const { t } = useTexts();
	const tone = toneOf({ type, missing, stage });
	// A list of closed pages mixes the endings: each line says its own.
	const standing = tone === "closed" ? t(outcome ? `outcome.${outcome}` : "tag.closed")
		: !listed && (tone === "missing" || tone === "build") ? t(`tag.${tone}`) : null;
	// The stage of a group build already says what it is.
	const kind = type === "build" || (listed && !missing && (type === "project" || type === "standard")) ? null : type;
	if (type === "person" || (!standing && !kind && !offers.length)) return null;
	return (
		<>
			{" "}
			<span className="tags">
				{standing && (
					<>
						<span className={`tag tag-${tone} tone-${tone}`}>{standing}</span>{" "}
					</>
				)}
				{kind && <span className={`tag tone-${kind}${missing ? " tag-open" : ""}`}>{t(`tag.${kind}`)}</span>}
				{offers.map((one) => <Fragment key={one}>{" "}<span className={`tag tag-open tone-${one}`}>{t(`tag.${one}`)}</span></Fragment>)}
			</span>
		</>
	);
}

export function Verified() {
	const { t } = useTexts();
	return <span className="verified" role="img" aria-label={t("verified")} title={t("verified")} />;
}

/** Blue when the thing exists, red and dotted for a request, green for a group build, grey once closed. */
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
			{item.verified && <Verified />}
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

/** "3 projects need it", with the number large enough to compare lines. */
export function NeedCount({ value }: { value: number }) {
	const { t, plural } = useTexts();
	if (value === 0) return <span className="need-count">{t("count.needed.none")}</span>;
	const [before, after] = plural("count.needed", value).split(String(value));
	return (
		<span className="need-count">
			{before}
			<b>{value}</b>
			{after}
		</span>
	);
}

/** The number of projects that need it, in the middle of a sentence. */
export function NeededText({ value }: { value: number }) {
	const { t, plural } = useTexts();
	return <span className="meta">{value === 0 ? t("count.needed.none") : plural("count.needed", value)}</span>;
}

/** How many sections of a group build are done, in words and as a line. */
export function Progress({ done, total }: { done: number; total: number }) {
	const { t, plural } = useTexts();
	return (
		<span className="progress">
			<progress value={done} max={total} aria-hidden="true" />
			{plural("build.sections", total)}{done > 0 && <>, {done === total ? t("build.all_done") : plural("build.done", done)}</>}
		</span>
	);
}

/** How many requests a project shows in a list. The others are on its page. */
const SOUGHT = 3;

/** One line per item: its name first, then what it is for, then its number. */
export function ItemList({
	entries, empty, listed, views, maintained = {}, requests = {}, contribute = [], pictures = {},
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
}) {
	const { lang, t, plural } = useTexts();
	if (entries.length === 0) return empty ? <p className="empty">{empty}</p> : null;
	return (
		<ul className="entries">
			{entries.map(({ ref, summary, summaryLang, pending, needed, progress, evidence }) => {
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
						{needed !== null && <NeedCount value={needed} />}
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
