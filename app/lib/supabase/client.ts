import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Config } from "../config";
import { needsSecureCookies } from "../session/cookies";

/**
 * A client for one request and one visitor. It must never be kept for another
 * one. Cookies and cache rules it asks for go to `answer`, sent at the end.
 */
export function createSupabaseClient(
	request: Request,
	config: Extract<Config, { mode: "supabase" }>,
	answer: Headers,
): SupabaseClient {
	const jar = new Map<string, string>();
	for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
		const separator = part.indexOf("=");
		if (separator > 0) jar.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
	}
	const secure = needsSecureCookies(new URL(request.url));
	/** One header per cookie: the last value written wins. */
	const written = new Map<string, string>();

	return createServerClient(config.supabaseUrl, config.supabaseKey, {
		// No script reads these cookies, so none may.
		cookieOptions: { path: "/", httpOnly: true, sameSite: "lax", secure },
		cookies: {
			getAll: () => [...jar].map(([name, value]) => ({ name, value })),
			setAll(cookies, cacheHeaders) {
				for (const { name, value, options } of cookies) {
					if (value) jar.set(name, value);
					else jar.delete(name);
					const parts = [`${name}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax"];
					if (secure) parts.push("Secure");
					if (options.maxAge !== undefined) parts.push(`Max-Age=${options.maxAge}`);
					written.set(name, parts.join("; "));
				}
				answer.delete("Set-Cookie");
				for (const cookie of written.values()) answer.append("Set-Cookie", cookie);
				for (const [name, value] of Object.entries(cacheHeaders)) answer.set(name, value);
			},
		},
	});
}

/**
 * A client for what goes on after the page is sent. It keeps the token already
 * checked and never renews it: the new cookie could no longer reach the browser.
 */
export function createBackgroundClient(
	config: Extract<Config, { mode: "supabase" }>, accessToken: string,
): SupabaseClient {
	return createClient(config.supabaseUrl, config.supabaseKey, { accessToken: async () => accessToken });
}
