import { DomainError } from "../domain/errors";
import { LIMITS } from "../domain/limits";

/** The part of the Cloudflare Images binding used here. */
export interface ImageEditor {
	input(stream: ReadableStream<Uint8Array>): {
		transform(options: { width: number; height: number; fit: "cover" | "scale-down" | "pad"; background?: string }): {
			output(options: { format: "image/webp" | "image/jpeg" | "image/png"; anim: false; quality?: number }): Promise<{ response(): Response }>;
		};
	};
}

const PHOTO_SIDE = 320;
const MAX_OUTPUT_BYTES = 299_999;

function validate(file: Blob) {
	if (file.size > LIMITS.photoBytes) throw new DomainError("error.photo.heavy");
	if (!file.size || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new DomainError("error.photo");
}

/**
 * Makes a photo small and square. What the file says besides the picture, such
 * as where it was taken, does not survive.
 */
export async function resizePhoto(editor: ImageEditor, photo: Blob): Promise<ArrayBuffer> {
	validate(photo);
	const bytes = await resize(editor, photo, PHOTO_SIDE, "cover", 85);
	if (bytes.byteLength > MAX_OUTPUT_BYTES) throw new DomainError("error.image.heavy");
	return bytes;
}

export function selectedImage(form: FormData): File | undefined {
	const file = form.get("image");
	return file instanceof File && (file.size > 0 || file.name) ? file : undefined;
}

/** Keep the whole screenshot, including labels at the edges. */
export async function resizeImage(editor: ImageEditor, file: File): Promise<ArrayBuffer> {
	validate(file);
	// Keep small type sharp. If we're close to the target, try the full size
	// again at lower quality. Always encode from the original, never a previous WebP.
	let bytes = await resize(editor, file, 1600, "scale-down", 85);
	if (bytes.byteLength <= MAX_OUTPUT_BYTES) return bytes;
	const nextSide = bytes.byteLength <= 450_000 ? 1600 : 1280;
	for (const [side, quality] of [[nextSide, 76], [960, 73], [640, 70], [320, 68]] as const) {
		bytes = await resize(editor, file, side, "scale-down", quality);
		if (bytes.byteLength <= MAX_OUTPUT_BYTES) return bytes;
	}
	throw new DomainError("error.image.heavy");
}

async function resize(
	editor: ImageEditor, photo: Blob, side: number, fit: "cover" | "scale-down", quality: number,
): Promise<ArrayBuffer> {
	try {
		const small = await editor.input(photo.stream())
			.transform({ width: side, height: side, fit })
			.output({ format: "image/webp", anim: false, quality });
		const response = small.response();
		if (!response.ok) throw new Error(`Image conversion failed (${response.status})`);
		const bytes = await response.arrayBuffer();
		if (bytes.byteLength === 0) throw new Error("empty picture");
		return bytes;
	} catch (error) {
		console.error(`Reading a photo failed: ${error instanceof Error ? error.message.slice(0, 200) : "unknown"}`);
		throw new DomainError("error.photo");
	}
}
