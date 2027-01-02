import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { cardSvg, shareCard } from "~/lib/share/card.server";
import { layout, widthOf } from "~/lib/share/layout";

vi.mock("@resvg/resvg-wasm/index_bg.wasm", async () => ({
	default: await WebAssembly.compile(readFileSync("node_modules/@resvg/resvg-wasm/index_bg.wasm")),
}));

describe("sharing an item", () => {
	it("keeps the full title next to a screenshot in both languages", () => {
		for (const title of ["Wiki de l’architecture de Lake Town", "Lake Town Architecture Wiki"]) {
			const { head } = layout(title, "", true);
			expect(head.lines).toHaveLength(2);
			expect(head.lines.join(" ")).toBe(title);
			expect(head.size).toBeGreaterThanOrEqual(50);
		}
	});

	it("allows long titles and bounds unbroken text", () => {
		const title = "Un répertoire de toutes les cartes anciennes de la métropole du Grand Paris";
		expect(layout(title, "", true).head.lines.join(" ")).toBe(title);
		const { head, body } = layout("W".repeat(80), "a".repeat(4000), true);
		expect(head.lines).toHaveLength(4);
		expect(head.lines.at(-1)).toMatch(/…$/);
		expect(body.lines.at(-1)).toMatch(/…$/);
		for (const line of head.lines) expect(widthOf(line, head.size)).toBeLessThanOrEqual(508);
		for (const line of body.lines) expect(widthOf(line, body.size, "body")).toBeLessThanOrEqual(508);
	});

	it("uses the whole width without a picture and never repeats a title", () => {
		const title = "Lake Town Architecture Wiki";
		expect(layout(title, title, false).head.lines).toEqual([title]);
		expect(layout(title, title, false).body.lines).toEqual([]);
	});

	it("crops a wide PNG inside the frame and renders its actual pixels", async () => {
		const card = { lang: "en", kind: "project", title: "Atlas", description: "Maps" } as const;
		const render = async (title: string) => {
			const png = await (await shareCard({ ...card, title })).arrayBuffer();
			const picture = { screenshot: "data:image/png;base64," + Buffer.from(png).toString("base64") };
			expect(cardSvg({ ...card, picture })).toContain('width="464" height="261"');
			return Buffer.from(await (await shareCard({ ...card, picture })).arrayBuffer());
		};
		expect((await render("North")).equals(await render("South"))).toBe(false);
	});

	it("escapes contributions, translates the label and action, and changes the frame", async () => {
		const card = { lang: "fr", kind: "project", title: "A & B", description: "<tag> [[Arbres]]" } as const;
		const fr = cardSvg(card);
		const en = cardSvg({ ...card, lang: "en", kind: "missing" });
		expect(fr).toContain("A &amp; B");
		expect(fr).toContain("&lt;tag&gt; Arbres");
		expect(fr).toContain("DONNÉES");
		expect(fr).toContain("En savoir plus");
		expect(en).toContain('width="1200" height="630" fill="#b94646"');
		expect(en).toContain('fill="white">REQUEST</text>');
		expect(en).toContain("Learn more");
		expect(fr.match(/fill="#\w+"/)?.[0]).not.toBe(en.match(/fill="#\w+"/)?.[0]);
		const image = await shareCard(card);
		const bytes = Buffer.from(await image.arrayBuffer());
		expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
	});
});
