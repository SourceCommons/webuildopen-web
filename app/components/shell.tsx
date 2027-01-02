import { Fragment, type ReactNode } from "react";
import { useLocation, useMatches, useRouteLoaderData } from "react-router";
import type { Lang, WritingLang } from "~/lib/domain/types";
import { formatAgo, formatDate, languageName, localDay, message, type MessageKey, type Params, plural, type PluralKey, t } from "~/lib/i18n/messages";
import { langFromPath } from "~/lib/i18n/paths";
import type { PageInfo } from "~/lib/views/page";
import { type CommunityRef, labelColours } from "~/lib/views/present";
import type { loader } from "~/root";

type Shell = Awaited<ReturnType<typeof loader>>;

export function useShell(): Shell | undefined {
	return useRouteLoaderData<typeof loader>("root");
}

/** Keep the current page open when following a reference off site. */
export function WebLink({ href, children, className, title, trusted }: {
	href: string; children: ReactNode; className?: string; title?: string; trusted?: boolean;
}) {
	const origin = useShell()?.origin;
	const { t } = useTexts();
	const external = /^https?:/i.test(href) && URL.canParse(href) && new URL(href).origin !== origin;
	return <a href={href} className={className} target={external ? "_blank" : undefined}
		rel={external ? (trusted ? "noreferrer" : "ugc nofollow noopener noreferrer") : undefined}
		title={title ?? (external && !trusted ? t("link.new_tab") : undefined)}>{children}</a>;
}

export function useLang(): Lang {
	// After a crash there is no data left, but the address still tells.
	const { pathname } = useLocation();
	return useShell()?.lang ?? langFromPath(pathname) ?? "en";
}

/** Interface texts in the reader's language. */
export function useTexts() {
	const lang = useLang();
	const timeZone = useShell()?.timeZone;
	return {
		lang,
		date: (iso: string) => formatDate(lang, iso, undefined, timeZone),
		ago: (iso: string) => formatAgo(lang, iso, undefined, timeZone),
		day: (iso: string) => localDay(iso, timeZone),
		t: (key: MessageKey, params?: Params) => t(lang, key, params),
		plural: (key: PluralKey, count: number) => plural(lang, key, count),
	};
}

/** What the current page says about itself, or undefined on an error page. */
export function usePageInfo(): PageInfo | undefined {
	const matches = useMatches();
	const last = matches.at(-1)?.loaderData as { page?: PageInfo } | undefined;
	return last?.page;
}

/** An interface text whose {places} are filled with elements, such as links. */
export function Rich({ k, ...places }: { k: MessageKey } & Record<string, ReactNode>) {
	const parts = message(useLang(), k).split(/\{(\w+)\}/);
	return parts.map((part, index) => (
		// Odd parts are the names between braces.
		<Fragment key={`${index}-${part}`}>{index % 2 === 1 ? places[part] : part}</Fragment>
	));
}

/** Communities by their names, set large: there is nothing else to say. */
export function CommunityNames({ communities }: { communities: CommunityRef[] }) {
	const texts = useTexts();
	return (
		<ul className="names">
			{communities.map(({ id, name, href, uses }) => (
				<li key={id}>
					<a href={href}>{name}</a> <span className="meta">{texts.plural("count.pages", uses)}</span>
				</li>
			))}
		</ul>
	);
}

/** A topic looks like a label to tie on, with a hole. A community is a plain name. */
export function TopicLabel({ id, name, href, colour = labelColours([id])[0] }: Pick<CommunityRef, "id" | "name"> & { href?: string; colour?: number }) {
	const look = `label label-${colour}`;
	return href ? <a className={look} href={href}><span>{name}</span></a> : <span className={look}><span>{name}</span></span>;
}

export function TopicLabels({ topics }: { topics: Pick<CommunityRef, "id" | "name" | "href">[] }) {
	const colours = labelColours(topics.map(({ id }) => id));
	return (
		<ul className="labels">
			{topics.map(({ id, name, href }, index) => (
				<li key={id}><TopicLabel id={id} name={name} href={href} colour={colours[index]} /></li>
			))}
		</ul>
	);
}

export function CsrfField() {
	return <input type="hidden" name="csrf" value={useShell()?.csrf ?? ""} />;
}

/** The original language, as it reads after "translated": "from English", "from Polish". */
export function fromLanguage(lang: Lang, code: WritingLang): string {
	const name = languageName(lang, code);
	if (lang === "en") return `from ${name}`;
	return /^[aeiouhàâéèêîôù]/i.test(name) ? `de l’${name}` : `du ${name}`;
}

/** Text remains selectable when the Clipboard API is unavailable. */
export function TextToCopy({ describedBy, label, button, done, event = "prompt-copied", children }: {
	describedBy?: string;
	/** What is copied. A message for an assistant when left out. */
	label?: string;
	button?: string;
	done?: string;
	event?: string;
	children: string;
}) {
	const { t } = useTexts();
	return (
		<div className="copy-panel" data-nosnippet="">
			<div className="copy-tools">
				<button type="button" hidden data-copy={event} data-copied={done ?? t("copy.done")} data-manual={t("copy.manual")}>{button ?? t("copy.button")}</button>
				<span className="meta" role="status" />
			</div>
			{/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
			<div className="to-copy" role="region" aria-label={label ?? t("assistant.label")} aria-describedby={describedBy} tabIndex={0}>
				{children}
			</div>
		</div>
	);
}
