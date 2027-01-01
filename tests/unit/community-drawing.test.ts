import { beforeEach, describe, expect, it, vi } from "vitest";

const save = vi.fn<(space: string, previous: string | null, picture: string | null) => Promise<void>>(async () => undefined);
const services = {
	user: { id: "ruth" }, session: { matchesCsrfToken: () => true, setFlash: () => undefined }, config: {},
	repository: { backdrops: { get: async () => null, save } },
};
vi.mock("~/lib/services.server", () => ({ getServices: () => services }));
vi.mock("~/lib/http/forms", async (original) => ({ ...await original<object>(), checkRate: async () => undefined }));
const space = { id: "maps", slugs: { fr: "maps", en: "maps" }, names: { fr: "maps", en: "maps" }, uses: 1, members: 1, efforts: 1, canManage: true };

const { action } = await import("~/routes/space");

async function send(fields: Record<string, string | File>) {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	const request = new Request("https://site.example/maps", { method: "POST", body });
	return action({ request, params: { space: "maps" }, context: {} } as unknown as Parameters<typeof action>[0]);
}
const file = (text: string) => new File([text], "drawing.svg", { type: "image/svg+xml" });
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 5"><path d="M0 0h1" onload="alert(1)"/></svg>';

describe("importing the drawing of a community", () => {
	beforeEach(() => {
		save.mockClear();
		space.canManage = true;
		Object.assign(services.repository, { findSpace: async () => space });
	});

	it("is cleaned before it is saved", async () => {
		await expect(send({ intent: "backdrop", previous: "", backdrop: file(SVG) })).resolves.toMatchObject({ status: 303 });
		expect(save).toHaveBeenCalledExactlyOnceWith("maps", null, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 5"><path d="M0 0h1"/></svg>');
	});

	it("can be taken away", async () => {
		const previous = "3f0c5b9e-6f0e-4b0e-9a38-0d6f4f1f2a11";
		await send({ intent: "unpaint", previous });
		expect(save).toHaveBeenCalledExactlyOnceWith("maps", previous, null);
	});

	it("is refused when it is empty, too heavy or from someone else", async () => {
		await expect(send({ intent: "backdrop", backdrop: file("") })).resolves.toMatchObject({ data: { errors: { form: { key: "error.backdrop" } } } });
		const heavy = SVG.replace("M0 0h1", "M0 0h1".repeat(90_000));
		await expect(send({ intent: "backdrop", backdrop: file(heavy) })).resolves.toMatchObject({ data: { errors: { form: { key: "error.backdrop.heavy" } } } });
		space.canManage = false;
		await expect(send({ intent: "backdrop", backdrop: file(SVG) })).rejects.toMatchObject({ init: { status: 403 } });
		expect(save).not.toHaveBeenCalled();
	});
});
