import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RELIEF } from "~/content/demo/relief";
import { cleanBackdrop } from "~/lib/domain/backdrop";
import { LIMITS } from "~/lib/domain/limits";

const clean = (text: string) => cleanBackdrop(new TextEncoder().encode(text));
const drawing = (inside: string, attributes = 'viewBox="0 0 10 5"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${inside}</svg>`;
const DOT = '<path d="M0 0h1v1z"/>';

describe("the drawing behind a community", () => {
	it("keeps what is drawn, and is stable once cleaned", () => {
		const kept = drawing(`<defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><g fill="url(#g)" transform="scale(2)">${DOT}</g>`);
		expect(clean(kept)).toContain('<g fill="url(#g)" transform="scale(2)"><path d="M0 0h1v1z"/></g>');
		expect(clean(clean(kept))).toBe(clean(kept));
		expect(clean(clean(RELIEF))).toBe(clean(RELIEF));
	});

	it("reads what drawing software writes", () => {
		const file = `\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n<!-- Made elsewhere -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://inkscape.org" width="200px" height="100px" inkscape:version="1">
<title>My map</title><metadata><rdf:RDF><cc:Work rdf:about=""/></rdf:RDF></metadata><sodipodi:namedview id="v"/>
<style type="text/css"><![CDATA[ .a{fill:#123456} @font-face{font-family:x;src:url(https://elsewhere.example/x)} ]]></style>
<a href="https://elsewhere.example"><path class='a' id="p" d="M0 0
L1 1"/></a><use xlink:href="#p" x="3"/></svg>`;
		expect(clean(file)).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><style type="text/css">.a{fill:#123456}</style>'
			+ '<g><path class="a" id="p" d="M0 0 L1 1"/></g><use href="#p" x="3"/></svg>');
	});

	it("drops all that could run, move or call another address", () => {
		const out = clean(drawing(`${DOT}<script>alert(1)</script><animate attributeName="href" to="javascript:alert(1)"/>
			<foreignObject><iframe src="https://elsewhere.example"></iframe></foreignObject>
			<path d="M0 0h1" onload="alert(1)" fill="url(https://elsewhere.example/a)" style="fill:url('//elsewhere.example')"/>
			<use href="https://elsewhere.example/a.svg#x"/><use href="data:image/svg+xml,x"/><feImage href="https://elsewhere.example"/>
			<rect width="1" height="1" fill="u\\72l(https://elsewhere.example)"/>`, 'viewBox="0 0 10 5" onload="alert(1)"'));
		expect(out).not.toMatch(/script|animate|foreign|iframe|onload|elsewhere|data:|alert|feImage|\\/i);
		expect(out).toContain('<path d="M0 0h1"/>');
	});

	it("refuses a file that is not a drawing, or hides something", () => {
		for (const text of [
			"", "<html></html>", "hello", drawing(""), drawing("<g></g>"), drawing(DOT, ""), drawing(DOT, 'viewBox="0 0 0 5"'),
			drawing("<g>"), drawing("</g>"), drawing(`<g>${DOT}</G>`), drawing(DOT) + drawing(DOT), drawing(`<path d=M0/>`),
			`<!DOCTYPE svg [<!ENTITY a "b">]>${drawing(DOT)}`, drawing(`<text>&a;</text>${DOT}`), drawing(`<text>&constructor;</text>${DOT}`),
			drawing(`<image href="data:image/png;base64,AAAA"/>${DOT}`),
			drawing(`<style>@import url(https://elsewhere.example);</style>${DOT}`), drawing(`<style>.a{fill:url(https://elsewhere.example)}</style>${DOT}`),
			drawing(`<style>&lt;/style&gt;&lt;script&gt;</style>${DOT}`),
			drawing("<g>".repeat(120) + DOT + "</g>".repeat(120)),
		]) expect(() => clean(text), text.slice(0, 120)).toThrow("error.backdrop");
		expect(() => cleanBackdrop(new Uint8Array([0xff, 0xfe, 0x3c]))).toThrow("error.backdrop");
	});

	it("refuses references that turn in circles or draw without end", () => {
		expect(() => clean(drawing(`<g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g>${DOT}`))).toThrow("error.backdrop");
		const bomb = Array.from({ length: 12 }, (_, index) => `<g id="l${index + 1}">${`<use href="#l${index}"/>`.repeat(10)}</g>`).join("");
		expect(() => clean(drawing(`<g id="l0">${DOT}</g>${bomb}`))).toThrow("error.backdrop");
	});

	it("accepts the drawings that the database gives as they are", () => {
		const file = readFileSync(join(import.meta.dirname, "../../supabase/migrations/20270101120300_first_drawings.sql"), "utf8");
		const drawings = [...file.matchAll(/\$svg\$(.+?)\$svg\$/g)].map(([, svg = ""]) => svg);
		expect(drawings).toHaveLength(3);
		for (const svg of drawings) expect(clean(svg) === svg).toBe(true);
	});

	it("stays under the limit", () => {
		expect(() => clean(drawing(`<path d="${"M0 0h1".repeat(LIMITS.backdropBytes / 6)}"/>`))).toThrow("error.backdrop.heavy");
	});

	it("writes the addresses inside the drawing without quotes, as the database expects", () => {
		const gradient = '<linearGradient id="a"><stop offset="0" stop-color="red"/></linearGradient>';
		const svg = clean(drawing(`${gradient}<rect width="1" height="1" style="fill:url(&quot;#a&quot;)"/><rect width="1" height="1" fill='url("#a")'/>`));
		expect(svg.match(/url\(#a\)/g)).toHaveLength(2);
	});
});
