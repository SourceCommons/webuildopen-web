import type { SupabaseClient } from "@supabase/supabase-js";
import { createContext, type RouterContextProvider } from "react-router";
import { createDemoAuth } from "./auth/demo";
import type { Auth } from "./auth/types";
import type { Config } from "./config";
import { DEMO_LIMITS, LIMITS, type TextLimits } from "./domain/limits";
import { isLang, type Lang, type Profile } from "./domain/types";
import { langFromPath, pagePath } from "./i18n/paths";
import { createDemoImporter } from "./importer/demo";
import { createLiveImporter } from "./importer/live";
import type { Importer } from "./importer/types";
import { openRateLimiter } from "./rate-limit/open";
import { demoRepositories } from "./own-repositories/demo";
import type { OwnRepositories } from "./own-repositories/types";
import type { RateLimiter } from "./rate-limit/types";
import { createDemoRepository } from "./repository/demo";
import type { Repository } from "./repository/types";
import { needsSecureCookies, readCookie, writeCookie } from "./session/cookies";
import { Session } from "./session/session";
import { LANG_COOKIE } from "./http/lang";
import { visitKey } from "./http/visit.server";
import { applySecurityHeaders } from "./http/security";
import { demoTranslator } from "./translator/demo";
import { translateWaiting } from "./translator/jobs";
import type { ImageEditor } from "./photos/resize";
import type { TextModel } from "./translator/workers-ai";

export function languageCookie(request: Request, lang: Lang): string {
	return writeCookie(LANG_COOKIE, lang, { secure: needsSecureCookies(new URL(request.url)), maxAge: 31_536_000 });
}

/** Everything a page needs to answer one request. */
export interface Services {
	config: Config;
	session: Session;
	auth: Auth;
	/** The person signed in, verified. */
	user: Profile | null;
	repository: Repository;
	importer: Importer;
	/** The public repositories of this person, to pick from. */
	ownRepositories: OwnRepositories;
	limiter: RateLimiter;
	limits: TextLimits;
	/** Public address of the site, for canonical addresses. */
	origin: string;
	/** Where the visitor reads from, so that a date is the one on their calendar. */
	timeZone: string;
	/** Makes the photos that people send small. Null where nobody can send one. */
	images: ImageEditor | null;
	notify?: (account: string) => void;
	/** What goes on once the page is sent: translating what this person wrote. */
	afterwards: (() => Promise<void>) | null;
	/** Applies to HTML, data responses and errors, whatever the request URL. */
	protectConversation(): void;
	/** Adds cookies, cache rules and security headers to the answer. */
	finish(response: Response): Promise<Response>;
}

/** What Cloudflare lends to the live site. */
export interface Machine {
	notify?: (account: string) => void;
	model?: TextModel;
	images?: ImageEditor;
}

/** The only place that chooses between the demo and the real services. */
export async function createServices(request: Request, config: Config, { model, images, notify }: Machine = {}): Promise<Services> {
	const url = new URL(request.url);
	const lang = langFromPath(url.pathname);
	const session = await Session.open(request, config.sessionSecret);
	/** Headers asked for by the sign-in library, Set-Cookie included. */
	const extraHeaders = new Headers();

	const common = {
		config,
		session,
		limiter: openRateLimiter,
		origin: config.appUrl ?? url.origin,
		timeZone: typeof request.cf?.timezone === "string" ? request.cf.timezone : "UTC",
		protectConversation() {
			extraHeaders.set("Cache-Control", "private, no-store");
			extraHeaders.set("X-Robots-Tag", "noindex, nofollow");
		},
		finish: (response: Response) => finish(response, { request, url, lang, config, session, extraHeaders }),
	};

	if (config.mode === "demo") {
		const auth = createDemoAuth(session);
		return {
			...common,
			auth,
			user: await auth.currentUser(),
			repository: createDemoRepository(session, demoTranslator),
			importer: createDemoImporter(lang ?? "en"),
			ownRepositories: demoRepositories,
			limits: DEMO_LIMITS,
			images: null,
			afterwards: null,
		};
	}

	const [
		{ createSupabaseClient, createBackgroundClient }, { createSupabaseAuth }, { createSupabaseRepository },
		{ createSupabaseRepositories },
	] = await Promise.all([
		import("./supabase/client"), import("./auth/supabase"), import("./repository/supabase"),
		import("./own-repositories/supabase"),
	]);
	const client = createSupabaseClient(request, config, extraHeaders);
	const auth = createSupabaseAuth(client, config, common.origin, () => {
		const staged = new Headers();
		return {
			client: createSupabaseClient(request, config, staged),
			accept() {
				extraHeaders.delete("Set-Cookie");
				for (const cookie of staged.getSetCookie()) extraHeaders.append("Set-Cookie", cookie);
			},
		};
	});
	const user = await auth.currentUser();
	const authSession = user && (model || url.pathname.includes("/actions/import") || url.searchParams.has("address"))
		? (await client.auth.getSession()).data.session : null;
	const token = authSession?.access_token;
	return {
		...common,
		auth,
		user,
		notify,
		repository: createSupabaseRepository(client, user, (page) => visitKey(page, request, config.sessionSecret), notify),
		importer: createLiveImporter(fetch, authSession?.provider_token),
		ownRepositories: createSupabaseRepositories(client, user?.id ?? null),
		limits: LIMITS,
		images: images ?? null,
		afterwards: token && model ? () => translate(createBackgroundClient(config, token), model, notify) : null,
	};
}

/** The page is already sent: a failure is only written in the logs. */
async function translate(client: SupabaseClient, model: TextModel, notify?: Machine["notify"]): Promise<void> {
	try {
		const [{ createSupabaseQueue }, { createWorkersAiEngine }] = await Promise.all([
			import("./translator/supabase-queue"), import("./translator/workers-ai"),
		]);
		await translateWaiting(createSupabaseQueue(client, notify), createWorkersAiEngine(model));
	} catch (error) {
		console.error(error instanceof Error ? error.message : "Translating failed.");
	}
}

async function finish(
	response: Response,
	{ request, url, lang, config, session, extraHeaders }: {
		request: Request;
		url: URL;
		lang: Lang | null;
		config: Config;
		session: Session;
		extraHeaders: Headers;
	},
): Promise<Response> {
	const headers = new Headers(response.headers);
	extraHeaders.forEach((value, name) => {
		if (name !== "set-cookie") headers.set(name, value);
	});
	for (const cookie of extraHeaders.getSetCookie()) headers.append("Set-Cookie", cookie);

	const sessionCookie = await session.commit();
	if (sessionCookie) headers.append("Set-Cookie", sessionCookie);
	if (session.contributionCookie) headers.append("Set-Cookie", session.contributionCookie);
	if (session.draftCookie) headers.append("Set-Cookie", session.draftCookie);
	// Remembers the last language read, for the next visit to "/".
	const asked = url.searchParams.get("lang");
	const read = lang ?? (isLang(asked) && headers.get("Content-Type")?.startsWith("text/html") ? asked : null);
	if (read && response.ok && readCookie(request.headers.get("Cookie"), LANG_COOKIE) !== read) {
		headers.append("Set-Cookie", languageCookie(request, read));
	}

	const personal = lang && [pagePath(lang, "signIn"), pagePath(lang, "add")].includes(url.pathname.replace(/\/+$/, ""));
	if (personal || /\/(gerer|manage)\/?$/.test(url.pathname) || session.hasPrivateDraft || url.searchParams.has("draft") || headers.has("Set-Cookie")) headers.set("Cache-Control", "private, no-store");
	else if (!headers.has("Cache-Control")) headers.set("Cache-Control", "private, no-cache");
	// Pages go out as written: Cloudflare would otherwise add its analytics script.
	headers.set("Cache-Control", `${headers.get("Cache-Control")}, no-transform`);
	// That also stops it from compressing them, so the site asks for it. Only for visitors:
	// the size of a page that holds the token of a form must say nothing about it.
	const accepted = String(request.cf?.clientAcceptEncoding ?? request.headers.get("Accept-Encoding"));
	if (request.method === "GET" && /\bgzip\b(?!\s*;\s*q=0(?!\.0*[1-9]))/.test(accepted) && !session.hasToken && /^text\/|^application\/atom/.test(headers.get("Content-Type") ?? "")) {
		headers.set("Content-Encoding", "gzip");
		headers.append("Vary", "Accept-Encoding");
	}
	// The same address answers with a page or with its text.
	if (/^text\/(html|markdown)/.test(headers.get("Content-Type") ?? "")) headers.append("Vary", "Accept");
	applySecurityHeaders(headers, url, config);
	if (extraHeaders.has("X-Robots-Tag")) headers.set("Referrer-Policy", "same-origin");
	return new Response(response.body, {
		status: response.status, statusText: response.statusText, headers,
	});
}

const servicesContext = createContext<Services>();

export function provideServices(context: RouterContextProvider, services: Services): void {
	context.set(servicesContext, services);
}

export function getServices(context: Readonly<RouterContextProvider>): Services {
	return context.get(servicesContext);
}
