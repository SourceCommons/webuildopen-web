import { LIMITS } from "./limits";

/** Returns a clean https address, or null when it is anything else. */
export function parseHttpsUrl(value: string): string | null {
	const text = value.trim();
	if (!text || text.length > LIMITS.url) return null;
	let url: URL;
	try {
		url = new URL(text);
	} catch {
		return null;
	}
	if (url.protocol !== "https:" || url.username || url.password) return null;
	if (!url.hostname.includes(".")) return null;
	return url.href;
}

/** Accepts "github.com/a/b" as people paste it, and still insists on https. */
export function parsePastedUrl(value: string): string | null {
	const text = value.trim();
	if (/\s/.test(text)) return null;
	if (/^https:\/\//i.test(text)) return parseHttpsUrl(text);
	if (/^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S/i.test(text)) return parseHttpsUrl(`https://${text}`);
	return null;
}

/** What people type in an address field: "example.org", "http://…" or the whole address. */
export function completeUrl(value: string): string {
	const text = value.trim();
	const isBare = /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+(:\d+)?([/?#]|$)/u.test(text);
	if (!isBare && !/^http:\/\//i.test(text)) return text;
	return text.replace(/^(?:http:\/\/)?([^/?#]*?)(:80)?(?=[/?#]|$)/i, "https://$1");
}

/** Same address, whatever the trailing slash, "www." or ".git". */
export function urlKey(value: string): string {
	try {
		const url = new URL(value);
		const host = url.hostname.toLowerCase().replace(/^www\./, "");
		const path = url.pathname.replace(/\/+$/, "").replace(/\.git$/, "");
		return `${host}${path}${url.search}`.toLowerCase();
	} catch {
		return value.toLowerCase();
	}
}

/** How an address is shown: without its scheme, which is always https. */
export function displayUrl(value: string): string {
	return value.replace(/^https:\/\//, "").replace(/\/$/, "");
}
