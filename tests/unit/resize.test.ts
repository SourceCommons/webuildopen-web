import { describe, expect, it } from "vitest";
import { type ImageEditor, resizeImage, resizePhoto } from "~/lib/photos/resize";

function image(size: number, type = "image/jpeg") {
	return new File([new Uint8Array(size)], "picture", { type });
}

function encoder(...sizes: number[]) {
	const attempts: { width: number; fit: string; quality?: number; input: number }[] = [];
	const editor: ImageEditor = {
		input: stream => ({
			transform: ({ width, fit }) => ({
				output: async ({ quality }) => {
					const input = (await new Response(stream).arrayBuffer()).byteLength;
					attempts.push({ width, fit, quality, input });
					const size = sizes.shift();
					if (!size) throw new Error("unexpected conversion");
					return { response: () => new Response(new Uint8Array(size)) };
				},
			}),
		}),
	};
	return { editor, attempts };
}

describe("uploaded images", () => {
	it("keeps the first good result for a file at the 5 MiB limit", async () => {
		const { editor, attempts } = encoder(299_999);
		const file = image(5 * 1024 * 1024, "image/png");
		expect((await resizeImage(editor, file)).byteLength).toBe(299_999);
		expect(attempts).toEqual([{ width: 1600, fit: "scale-down", quality: 85, input: file.size }]);
	});

	it("retries a 280 kB JPEG from the original when encoding makes it larger", async () => {
		const { editor, attempts } = encoder(600_000, 340_000, 205_000);
		expect((await resizeImage(editor, image(280_000))).byteLength).toBe(205_000);
		expect(attempts.map(a => a.input)).toEqual([280_000, 280_000, 280_000]);
		expect(attempts.map(a => a.width)).toEqual([1600, 1280, 960]);
		expect(attempts.every(a => a.fit === "scale-down")).toBe(true);
	});

	it("preserves resolution if lowering quality alone is enough", async () => {
		const { editor, attempts } = encoder(300_000, 255_000);
		await resizeImage(editor, image(500_000, "image/webp"));
		expect(attempts.map(a => [a.width, a.quality])).toEqual([[1600, 85], [1600, 76]]);
	});

	it("bounds retries and never stores an oversized result", async () => {
		const { editor, attempts } = encoder(...Array<number>(6).fill(400_000));
		await expect(resizeImage(editor, image(480_000))).rejects.toMatchObject({ key: "error.image.heavy" });
		expect(attempts).toHaveLength(5);
	});

	it("crops only profile photos", async () => {
		const { editor, attempts } = encoder(45_000);
		await resizePhoto(editor, image(5 * 1024 * 1024));
		expect(attempts).toEqual([{ width: 320, fit: "cover", quality: 85, input: 5 * 1024 * 1024 }]);
	});

	it("checks size and format before calling the encoder", async () => {
		const { editor, attempts } = encoder();
		for (const upload of [resizePhoto, resizeImage]) {
			await expect(upload(editor, image(5 * 1024 * 1024 + 1))).rejects.toMatchObject({ key: "error.photo.heavy" });
			await expect(upload(editor, image(100, "text/plain"))).rejects.toMatchObject({ key: "error.photo" });
		}
		expect(attempts).toHaveLength(0);
	});
});
