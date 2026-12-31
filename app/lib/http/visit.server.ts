const encoder = new TextEncoder();

/** One tag per page and network address, independent of language, account and referring URL.
 * Only the Worker sees the address. Never use client-provided forwarding headers. */
export async function visitKey(page: string, request: Request, secret: string): Promise<string> {
	const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const address = request.headers.get("CF-Connecting-IP") ?? "unknown";
	const value = encoder.encode(`visit:${page}:${address}`);
	const tag = new Uint8Array(await crypto.subtle.sign("HMAC", key, value));
	return Array.from(tag.subarray(0, 16), (n) => n.toString(16).padStart(2, "0")).join("");
}
