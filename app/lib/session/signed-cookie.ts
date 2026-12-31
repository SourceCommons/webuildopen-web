/**
 * Compressed, signed cookie values. The content is readable by its owner: it is
 * protected against changes, not against reading. Never put a secret in it.
 */
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
	const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
	return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** Largest content we accept to inflate, so a small cookie cannot blow up. */
const MAX_INFLATED_BYTES = 64 * 1024;

async function pipe(
	bytes: Uint8Array<ArrayBuffer>,
	transform: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
	const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > MAX_INFLATED_BYTES) {
			await reader.cancel();
			throw new Error("Cookie content is too large");
		}
		chunks.push(value);
	}
	const result = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		result.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return result;
}

function importKey(secret: string): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		"raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"],
	);
}

export async function seal(content: unknown, secret: string): Promise<string> {
	const deflated = await pipe(
		encoder.encode(JSON.stringify(content)),
		new CompressionStream("deflate-raw"),
	);
	const payload = toBase64Url(deflated);
	const signature = await crypto.subtle.sign("HMAC", await importKey(secret), encoder.encode(payload));
	return `${payload}.${toBase64Url(new Uint8Array(signature))}`;
}

/** Returns null for anything that was not sealed with this secret. */
export async function unseal(value: string, secret: string): Promise<unknown> {
	const [payload, signature, extra] = value.split(".");
	if (!payload || !signature || extra !== undefined) return null;
	try {
		const valid = await crypto.subtle.verify(
			"HMAC", await importKey(secret), fromBase64Url(signature), encoder.encode(payload),
		);
		if (!valid) return null;
		const inflated = await pipe(fromBase64Url(payload), new DecompressionStream("deflate-raw"));
		return JSON.parse(decoder.decode(inflated));
	} catch {
		return null;
	}
}
