import { receiveDraft } from "./agent-drafts";
import { collect } from "./audience";
import { announce } from "./index-now";
import { createRequestHandler, RouterContextProvider } from "react-router";
import { type Config, ConfigError, readConfig } from "../app/lib/config";
import { drawingResponse } from "../app/lib/http/drawings";
import { isSameOriginRequest } from "../app/lib/http/security";
import { textVersion } from "../app/lib/http/text-version";
import { createServices, provideServices } from "../app/lib/services.server";
import type { ImageEditor } from "../app/lib/photos/resize";
import type { TextModel } from "../app/lib/translator/workers-ai";

export { MailSignal } from "./mail";

const handleRequest = createRequestHandler(
	() => import("virtual:react-router/server-build"),
	import.meta.env.MODE,
);

function plainText(message: string, status: number): Response {
	return new Response(`${message}\n`, {
		status,
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "no-store",
			"X-Robots-Tag": "noindex, nofollow",
		},
	});
}

/** Workers AI, or its stand-in during the tests. The live site only has the first. */
function textModel(env: Env): TextModel | undefined {
	const address = import.meta.env.DEV ? (env as { TEXT_MODEL_URL?: string }).TEXT_MODEL_URL : undefined;
	if (!address) return (env as { AI?: TextModel }).AI;
	return {
		async run(model, input) {
			const answer = await fetch(address, { method: "POST", body: JSON.stringify({ model, input }) });
			return answer.json();
		},
	};
}

/** Cloudflare Images. During the tests, a stand-in that leaves photos as they are. */
function imageEditor(env: Env): ImageEditor | undefined {
	const { IMAGES, TEXT_MODEL_URL } = env as { IMAGES?: ImageEditor; TEXT_MODEL_URL?: string };
	if (!import.meta.env.DEV || !TEXT_MODEL_URL) return IMAGES;
	return { input: (photo) => ({ transform: () => ({ output: async () => ({ response: () => new Response(photo) }) }) }) };
}

export default {
	async fetch(received, env, context) {
		let request: Request = received;
		let config: Config;
		try {
			config = readConfig(env);
		} catch (error) {
			if (!(error instanceof ConfigError)) throw error;
			console.error(error.message);
			return plainText(error.message, 503);
		}

		const url = new URL(request.url);
		if (url.pathname === "/api/drafts") return receiveDraft(request, config);
		const isRead = request.method === "GET" || request.method === "HEAD";
		if (!isRead && !isSameOriginRequest(request)) {
			return plainText("This form was not sent from this site.", 403);
		}

		// One public address: "www" and plain http lead to it, page included.
		if (isRead && config.mode === "supabase" && config.appUrl && url.origin !== config.appUrl) {
			return Response.redirect(config.appUrl + url.pathname + url.search, 301);
		}

		if (url.pathname === "/actions/audience") {
			return config.audience && url.origin === config.appUrl
				? collect(request, config.audience)
				: plainText("Not found", 404);
		}

		const drawing = isRead ? drawingResponse(url.pathname) : null;
		if (drawing) return drawing;

		const text = isRead ? textVersion(request) : null;
		if (text) request = new Request(text, request);

		const channel = (account: string) => (context.exports.MailSignal as unknown as DurableObjectNamespace).getByName(account);
		const services = await createServices(request, config, {
			model: textModel(env), images: imageEditor(env),
			notify(account) {
				context.waitUntil(Promise.resolve().then(() => channel(account).fetch("https://mail/changed", { method: "POST" })).then(
					() => undefined, () => console.error("Message notification failed"),
				));
			},
		});
		if (url.pathname === "/actions/live") {
			if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket"
				|| request.headers.get("Origin") !== url.origin || !services.user || config.mode !== "supabase") {
				return plainText("Forbidden", 403);
			}
			return channel(services.user.id).fetch("https://mail/live", { headers: { Upgrade: "websocket" } });
		}
		if (url.pathname === "/actions/unread") {
			if (!services.user || request.method !== "GET") return plainText("Forbidden", 403);
			services.protectConversation();
			const [counts, news] = await Promise.all([services.repository.unreadBySender(), services.repository.unreadNews()]);
			return services.finish(Response.json({
				owner: services.user.id, news, count: Object.values(counts).reduce((sum, n) => sum + n, 0),
			}));
		}
		const routerContext = new RouterContextProvider();
		provideServices(routerContext, services);
		const response = await services.finish(await handleRequest(request, routerContext));
		// Read at the address of the page, the text is the page itself. Search results stay out of search engines.
		if (text && config.mode !== "demo" && !url.searchParams.has("q")) response.headers.delete("X-Robots-Tag");
		const written = services.afterwards && !request.headers.has("X-Mail-Viewer") && response.status < 400 && !/^\/(photos|images)\//.test(url.pathname)
			? services.afterwards() : Promise.resolve();
		// Once the page is translated, both languages are worth reading.
		context.waitUntil(import.meta.env.PROD && config.mode !== "demo" && services.user
			? written.then(() => announce(services.repository, request, response, services.origin)) : written);
		return response;
	},
} satisfies ExportedHandler<Env>;
