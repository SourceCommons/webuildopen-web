import { Audience } from "./components/audience-panel";
import type { ReactNode } from "react";
import { isRouteErrorResponse, Outlet, useRouteError, useRouteLoaderData } from "react-router";
import type { Route } from "./+types/root";
import { NotFoundView } from "./components/not-found";
import { SearchForm } from "./components/search-form";
import { CsrfField, useLang, usePageInfo, useShell, useTexts, WebLink } from "./components/shell";
import { picturePath } from "./lib/domain/drawings";
import { LIMITS } from "./lib/domain/limits";
import { COPY_INTEGRITY, FORMAT_INTEGRITY, MENTIONS_INTEGRITY } from "./lib/http/security";
import { langFromPath, draftsPath, messagesPath, pagePath, homePath, itemPath, SOURCE_CODE } from "./lib/i18n/paths";
import { visitorLang } from "./lib/http/lang";
import { getServices } from "./lib/services.server";
import { isEmptyDemoState } from "./lib/session/demo-state";
import { HOME_ALTERNATES, structuredData } from "./lib/views/page";
import font from "@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-opsz-normal.woff2?url";
import drafts from "./components/drafts.js?raw";
import live from "./components/live.js?raw";
import stylesheet from "./styles.css?url";

export async function loader({ request, context, params }: Route.LoaderArgs) {
	const { config, session, user, repository, origin, timeZone } = getServices(context);
	const url = new URL(request.url);
	const lang = langFromPath(url.pathname) ?? visitorLang(request);
	const demo = config.mode === "demo";
	const canReset = demo && !isEmptyDemoState(session.demo);
	const path = url.pathname.replace(/\/+$/, "");
	const hasForm = Boolean(params.slug) || user !== null || canReset || path === pagePath(lang, "signIn") || path === pagePath(lang, "add");
	const [page, unread, counts] = await Promise.all([
		user?.itemId ? repository.getItems([user.itemId]).then((items) => items.get(user.itemId ?? "")) : undefined,
		user ? repository.unreadNews() : 0,
		user && path !== messagesPath(lang) ? repository.unreadBySender() : null,
	]);
	return {
		lang,
		demo,
		audience: Boolean(config.audience),
		canReset,
		draftImageKey: session.draftImageKey,
		writing: Boolean(params.slug) || path === pagePath(lang, "add"),
		finished: session.takeFinishedWriting(),
		origin,
		timeZone,
		path,
		// Keep auth redirects under an allowlisted language prefix, even for /cartes.
		here: (langFromPath(path) ? path : pagePath(lang, "communities") + path) + (url.search.length <= 1600 ? url.search : ""),
		query: path === pagePath(lang, "search") ? (url.searchParams.get("q") ?? "").slice(0, LIMITS.query) : "",
		// A community return redirects once before the confirmation can be shown.
		flash: path.startsWith(pagePath(lang, "communities") + "/") ? null : session.takeFlash(),
		csrf: hasForm ? session.csrfToken() : null,
		user: user && {
			id: user.id, name: user.name, picture: picturePath(user), unread,
			unreadMessages: counts ? Object.values(counts).reduce((sum, count) => sum + count, 0) : 0,
			href: page ? itemPath(lang, page.slugs[lang]) : null,
			edit: page ? itemPath(lang, page.slugs[lang], "edit") : null,
		},
	};
}

/** What went wrong, when there is no page to show. */
function problem(error: unknown): "not_found" | "expired" | "too_large" | "broken" {
	const status = isRouteErrorResponse(error) ? error.status : 500;
	if (status === 413) return "too_large";
	return status === 404 ? "not_found" : status === 403 ? "expired" : "broken";
}

function Head() {
	const error = useRouteError();
	const shell = useShell();
	const page = usePageInfo();
	const { t } = useTexts();
	const isHome = shell && shell.path === homePath(shell.lang);
	const brand = t("site.brand");
	const address = shell && page ? shell.origin + (page.canonical ?? page.alternates[shell.lang]) : null;
	const sharedTitle = isHome ? t("home.sentence") : page?.communitySlug ? page.headTitle : page?.title;
	const image = shell && shell.origin + (page?.shareImage?.path ?? `/images/share/${shell.lang}?v=10`);
	const languages = page?.languages ?? page?.alternates;
	const imageAlt = page?.shareImage?.alt ?? t("home.sentence");
	const title = isHome ? (page?.title ?? brand) : `${page?.headTitle ?? page?.title ?? t(`page.${problem(error)}.title`)} – ${brand}`;
	return (
		<head>
			<meta charSet="utf-8" />
			<meta name="viewport" content="width=device-width, initial-scale=1" />
			<title>{title}</title>
			{/* Search Console follows the root redirect to either language. */}
			{isHome && shell.origin === "https://webuildopen.com" && (
				<meta name="google-site-verification" content="o0i5wERA9S1huB8w5svtqVM_w7B4W9DyQPCkcTz13PU" />
			)}
			{page && <meta name="description" content={page.description} />}
			{(shell?.demo || !page || page.noindex) && <meta name="robots" content="noindex" />}
			{shell && !shell.demo && page && !page.noindex && <meta name="robots" content="max-image-preview:large" />}
			{shell && address && languages && !page?.noindex && (
				<>
					<link rel="canonical" href={address} />
					<link rel="alternate" hrefLang="fr" href={shell.origin + languages.fr} />
					<link rel="alternate" hrefLang="en" href={shell.origin + languages.en} />
					<link rel="alternate" hrefLang="x-default" href={shell.origin + languages.en} />
				</>
			)}
			{page?.text && <link rel="alternate" type="text/markdown" href={page.text} />}
			{page?.feed && <link rel="alternate" type="application/atom+xml" href={page.feed} />}
			<link rel="preload" href={font} as="font" type="font/woff2" crossOrigin="anonymous" />
			<link rel="stylesheet" href={stylesheet} />
			<link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192" />
			<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48 64x64" />
			<link rel="icon" href="/mark.svg" type="image/svg+xml" sizes="any" />
			<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=10" />
			<link rel="manifest" href="/site.webmanifest?v=10" />
			<meta name="theme-color" content="#ffffff" />
			{/* What a message or a social network shows when someone shares the page. */}
			{address && page && !page.noindex && (
				<>
					<meta property="og:type" content="website" />
					<meta property="og:site_name" content={t("site.name")} />
					<meta property="og:title" content={sharedTitle} />
					<meta property="og:description" content={page.description} />
					<meta property="og:url" content={address} />
					<meta property="og:locale" content={shell?.lang === "fr" ? "fr_FR" : "en_US"} />
					<meta property="og:image" content={image ?? undefined} />
					<meta property="og:image:type" content="image/png" />
					<meta name="twitter:title" content={sharedTitle} />
					<meta name="twitter:description" content={page.description} />
					<meta property="og:image:width" content="1200" />
					<meta property="og:image:height" content="630" />
					<meta property="og:image:alt" content={imageAlt} />
					<meta name="twitter:image" content={image ?? undefined} />
					<meta name="twitter:image:alt" content={imageAlt} />
					<meta name="twitter:card" content="summary_large_image" />
				</>
			)}
			{address && page && !page.noindex && structuredData(page, address).map((one, index) => (
				<script
					key={index}
					type="application/ld+json"
					// Data, not code. "<" is escaped so that no text can close the element.
					dangerouslySetInnerHTML={{ __html: JSON.stringify(one).replaceAll("<", "\\u003c") }}
				/>
			))}
		</head>
	);
}

function DemoLine() {
	const shell = useShell();
	const { t } = useTexts();
	if (!shell?.demo) return null;
	return (
		<div className="demo-line">
			<span>{t("demo.line")}</span>
			{shell.canReset && (
				<form method="post" action="/actions/reset-demo">
					<CsrfField />
					<input type="hidden" name="next" value={homePath(shell.lang)} />
					<button className="as-link">{t("demo.reset")}</button>
				</form>
			)}
		</div>
	);
}

function TopBar() {
	const shell = useShell();
	const page = usePageInfo();
	const { lang, t } = useTexts();
	const here = shell?.here ?? homePath(lang);
	// The thread loader has the up-to-date total after marking the displayed messages.
	const inbox = useRouteLoaderData<typeof import("./routes/messages").loader>(`${lang}/messages`);
	const count = inbox?.unreadTotal ?? shell?.user?.unreadMessages ?? 0;
	const isSignIn = shell?.path === pagePath(lang, "signIn");
	return (
		<div className={isSignIn ? "top compact" : "top"}>
			<div className="brand">
				<a className="site-name" href={homePath(lang)} title={t("nav.home")}><img src="/mark.svg?v=10" alt="" width="28" height="28" />{t("site.brand")}</a>
				{/* The page of a community says its name once, in large. */}
				{page?.community && (
					<>
						{" "}
						<span className="community">
							<span className="slash">/</span>{" "}
							<a className="community-name" href={page.community.href}><bdi>{page.community.slug}</bdi></a>
						</span>
					</>
				)}
			</div>
			{/* The front page shows it in large, under its introduction. */}
			{!isSignIn && shell?.path !== homePath(lang) && <SearchForm />}
			<div className="account">
				{!isSignIn && (shell?.user ? (
					<>
						<a href={pagePath(lang, "news")} data-news={t("nav.news")} aria-live="polite" aria-current={here === pagePath(lang, "news") ? "page" : undefined}>
							{shell.user.unread > 0 && here !== pagePath(lang, "news")
								? t("nav.news_count", { count: shell.user.unread })
								: t("nav.news")}
						</a>
						<a href={messagesPath(lang)} data-mail={shell.user.id} data-label={t("nav.messages")}
							aria-live="polite" aria-current={here === messagesPath(lang) ? "page" : undefined}>
							{count > 0 ? t("nav.messages_count", { count }) : t("nav.messages")}
						</a>
						<a className="account-link" href={pagePath(lang, "signIn", { next: here })}>
							<img src={shell.user.picture} width="28" height="28" alt="" />
							<span className="account-name">{t("auth.account")}</span>
						</a>
					</>
				) : (
					<a className="account-link" href={pagePath(lang, "signIn", { next: here })}>{t("auth.sign_in")}</a>
				))}
			</div>
		</div>
	);
}

const MENU = ["missing", "builds", "projects", "resources", "communities"] as const;

/** One line on every page. The list that holds the current page stands out too. */
function Menu() {
	const shell = useShell();
	const page = usePageInfo();
	const { lang, t } = useTexts();
	// Standards are listed next to resources.
	const parents = page?.crumbs.map(({ href }) => (href === pagePath(lang, "standards") ? pagePath(lang, "resources") : href));
	const current = (href: string) => {
		if (shell?.path === href) return "page";
		return parents?.includes(href) || (shell?.path === pagePath(lang, "standards") && href === pagePath(lang, "resources")) ? "true" : undefined;
	};
	return (
		<nav className="menu" aria-label={t("nav.label")}>
			<ul>
				{MENU.map((key) => (
					<li key={key}>
						<a href={pagePath(lang, key)} aria-current={current(pagePath(lang, key))}>{t(`nav.${key}`)}</a>
					</li>
				))}
			</ul>
		</nav>
	);
}

export function Layout({ children }: { children: ReactNode }) {
	const shell = useShell();
	const { lang, t } = useTexts();
	const languages = usePageInfo()?.alternates ?? HOME_ALTERNATES;
	const main = (
		<main id="main" tabIndex={-1}>
			{shell?.flash && shell.path !== pagePath(lang, "signIn") && (
				<p className="flash" role="status">
					{t(`flash.${shell.flash}`)}
					{shell.flash === "signed_in" && shell.user && (
						<> <a href={pagePath(lang, "signIn", { next: shell.here })}>{shell.user.name}</a></>
					)}
				</p>
			)}
			{children}
		</main>
	);
	return (
		<html lang={useLang()}>
			<Head />
			<body data-finished={shell?.finished} data-writer={shell?.user?.id} data-keep-image={shell?.draftImageKey || undefined} data-live={shell?.user && !shell.demo ? "" : undefined}>
				<a className="skip" href="#main">
					{t("nav.skip")}
				</a>
				<div className="site">
					<header>
						<DemoLine />
						<TopBar />
						{shell?.path !== pagePath(lang, "signIn") && <Menu />}
					</header>
					{main}
					<footer className="bottom">
						<p>
							<a href={pagePath(lang, "about")}>{t("nav.about")}</a>{" "}
							<a href={pagePath(lang, "roadmap")}>{t("nav.roadmap")}</a>{" "}
							<a href={pagePath(lang, "privacy")}>{t("nav.privacy")}</a>{" "}
							<a href={pagePath(lang, "terms")}>{t("nav.terms")}</a>{" "}
							<WebLink href={SOURCE_CODE} trusted>{t("nav.source")}</WebLink>
							{shell?.audience && <button type="button" className="as-link" id="audience-settings" hidden>{t("audience.title")}</button>}
						</p>
						<details className="language-choice">
							<summary title={t("nav.language")}>{lang === "fr" ? "Français" : "English"}</summary>
							<div>
								<a href={languages.en} hrefLang="en" lang="en" aria-current={lang === "en" ? "true" : undefined}>English</a>
								<a href={languages.fr} hrefLang="fr" lang="fr" aria-current={lang === "fr" ? "true" : undefined}>Français</a>
							</div>
						</details>
					</footer>
				</div>
				{shell?.writing && <script dangerouslySetInnerHTML={{ __html: drafts }} />}
				{shell && (shell.writing || shell.path === messagesPath(lang) || shell.path.startsWith(draftsPath(lang))) && (
					<script src="/format.js" integrity={FORMAT_INTEGRITY} defer data-labels={JSON.stringify({
						group: t("format.group"), initial: t("format.initial"), bold: t("format.bold"),
						italic: t("format.italic"), strike: t("format.strike"), underline: t("format.underline"),
						link: t("format.link"), code: t("format.code"), quote: t("format.quote"),
						text: t("format.text"), limit: t("format.limit"),
					})} />
				)}
				{shell && (shell.writing || shell.path.startsWith(draftsPath(lang))) && (
					<script src="/mentions.js" integrity={MENTIONS_INTEGRITY} defer data-labels={JSON.stringify({
						pick: t("mention.pick"), none: t("link.none"), retry: t("link.retry"), long: t("mention.long"), hint: t("mention.hint"),
					})} />
				)}
				<script src="/copy.js" integrity={COPY_INTEGRITY} defer />
				{shell?.audience && <Audience />}
				{shell?.user && <script dangerouslySetInnerHTML={{ __html: live }} />}
			</body>
		</html>
	);
}

export default function App() {
	return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	const { lang, t } = useTexts();
	const key = problem(error);
	if (key === "not_found") return <NotFoundView />;
	return (
		<>
			<h1 className="sentence">{t(`page.${key}.title`)}</h1>
			<p className="lead">{t(`page.${key}.text`)}</p>
			<p className="row">
				<a className="button" href={homePath(lang)}>{t("page.back_home")}</a>
			</p>
		</>
	);
}
