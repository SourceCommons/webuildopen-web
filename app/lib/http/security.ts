import type { Config } from "../config";

export const EXPERT_INTEGRITY = "sha256-22IbvKxE1MP4u0DdJu4n/UBJhB8bMJkxsAnPJV8fqrY=";
export const PROMPT_FILES_INTEGRITY = "sha256-womo7BDcA6UfPmZnQeIYue7Uenf/xonKkx4jBeFc52k=";
export const TAG_PICKER_INTEGRITY = "sha256-6rFQutVAm2IrCFr3VmOLDkMEsdcny0K1fEFznBLt2AU=";
export const COPY_INTEGRITY = "sha256-hFFj7EfaPpibRfyqduBFZH8Z57JPJXg//tZRKhHSew0=";
export const MENTIONS_INTEGRITY = "sha256-Fca7+Cf5dYwxvG5GYLsoUTUt/AREEWQb0gmdBkFnwRo=";
export const FORMAT_INTEGRITY = "sha256-POz5OlnV18wtRHMcGcwrgbFb820+nvZvWJzwECu/kWU=";

/**
 * Only the fingerprinted helpers can run. Forms only post to this site; in
 * real mode the sign-in form then continues on the identity providers, and some
 * browsers apply form-action to that redirect too.
 */
export function contentSecurityPolicy(config: Config): string {
	const formTargets =
		config.mode === "demo"
			? "'self'"
			: `'self' ${new URL(config.supabaseUrl).origin} https://accounts.google.com https://github.com https://x.com https://twitter.com https://www.linkedin.com`;
	return [
		"default-src 'none'",
		`script-src '${COPY_INTEGRITY}' 'sha256-jjeQ6QNyFhBdrzQtlGAaKsfwKYH+tSFIasGi7iH6X4o=' 'sha256-F7XMpRRGqgPy3qZTHNuoAmhVK54lTtGBNqQsGDsf464=' 'sha256-Vj5E80npmR3VsPEKjuYMZ+MBLhqlpLM5AIpKzP2hCXY=' 'sha256-/DbO4lWYXs4Db15pOoKiFieq5AMiHXAwu1BrKEHWVOI=' 'sha256-TAVBVnZkpbeg64qvuA6ulnI6lpGU0BzVmgNoDchQjv4=' 'sha256-6+oFFM3fAHlxRVMT/CXuqqCRgp0U74gLLBkgTcd6qhQ=' '${FORMAT_INTEGRITY}' '${MENTIONS_INTEGRITY}' '${TAG_PICKER_INTEGRITY}' '${EXPERT_INTEGRITY}' '${PROMPT_FILES_INTEGRITY}'`,
		"style-src 'self'",
		"font-src 'self'",
		"manifest-src 'self'",
		"img-src 'self'",
		`connect-src 'self'${config.appUrl ? " " + config.appUrl.replace(/^http/, "ws") : ""}`,
		`form-action ${formTargets}`,
		"base-uri 'none'",
		"frame-ancestors 'none'",
	].join("; ");
}

/**
 * A drawing sent by someone is cleaned first. Opened on its own, it still runs nothing and
 * calls no other address. The policy of the site would also refuse its own colours.
 */
export const DRAWING_POLICY = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

export function applySecurityHeaders(headers: Headers, url: URL, config: Config): void {
	// Extra restrictions on a particular response, such as sandbox on an upload, also apply.
	if (headers.get("Content-Security-Policy") !== DRAWING_POLICY) headers.append("Content-Security-Policy", contentSecurityPolicy(config));
	headers.set("X-Content-Type-Options", "nosniff");
	headers.set("X-Frame-Options", "DENY");
	headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
	headers.set("Permissions-Policy", "camera=(), geolocation=(), microphone=()");
	headers.set("Cross-Origin-Opener-Policy", "same-origin");
	// The browser fetches a page as soon as someone points at its link. The rules leave
	// out the pages that change something when they are read.
	if (headers.get("Content-Type")?.startsWith("text/html")) headers.set("Speculation-Rules", '"/speculation-rules.json"');
	if (url.protocol === "https:") {
		headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
	}
	// The demo holds invented projects: they must never reach a search engine.
	if (config.mode === "demo") headers.set("X-Robots-Tag", "noindex, nofollow");
}

/** First barrier against forged forms, before the token each form carries. */
export function isSameOriginRequest(request: Request): boolean {
	const origin = request.headers.get("Origin");
	if (origin) return origin === new URL(request.url).origin;
	return request.headers.get("Sec-Fetch-Site") === "same-origin";
}
