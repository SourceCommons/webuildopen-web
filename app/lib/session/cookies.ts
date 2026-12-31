export function readCookie(header: string | null, name: string): string | null {
	for (const part of (header ?? "").split(";")) {
		const separator = part.indexOf("=");
		if (separator > 0 && part.slice(0, separator).trim() === name) {
			return part.slice(separator + 1).trim();
		}
	}
	return null;
}

export interface CookieOptions {
	/** Seconds. Left out, the cookie ends with the browser session. */
	maxAge?: number;
	secure: boolean;
}

export function writeCookie(name: string, value: string, options: CookieOptions): string {
	const parts = [`${name}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax"];
	if (options.secure) parts.push("Secure");
	if (options.maxAge !== undefined) parts.push(`Max-Age=${options.maxAge}`);
	return parts.join("; ");
}

/** Every cookie is Secure, except on a plain http address of this computer. */
export function needsSecureCookies(url: URL): boolean {
	const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
	return !(url.protocol === "http:" && local);
}
