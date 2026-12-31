/** Readers have none of the fonts of the site, so the width of each half is set from an average. */
const CHAR = 6.6;
const PAD = 10;

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

/** A small picture for a README: the name of the site, then what the page is waiting for. */
export function badgeSvg(name: string, value: string): string {
	const halves = [name, value].map((text) => ({ text: escape(text), length: Math.round([...text].length * CHAR) }));
	const [left, right] = halves.map(({ length }) => length + 2 * PAD) as [number, number];
	const words = (half: typeof halves[number] | undefined, x: number) =>
		`<text x="${x}" y="14" textLength="${half?.length}">${half?.text}</text>`;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${left + right}" height="20" role="img" aria-label="${escape(`${name}: ${value}`)}">`
		+ `<rect width="${left}" height="20" fill="#131d31"/><rect x="${left}" width="${right}" height="20" fill="#133ea5"/>`
		+ `<g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11">${words(halves[0], PAD)}${words(halves[1], left + PAD)}</g></svg>`;
}
