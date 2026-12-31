import advances from "./advances.json";

// Glyph advances of the two bundled Bricolage faces, in thousandths of an em.
// Measure before drawing so that the Worker only needs one SVG render per card.
export function widthOf(text: string, size: number, face: keyof typeof advances = "title") {
	const metrics: Record<string, number> = advances[face];
	let width = 0;
	for (const char of text) width += metrics[char] ?? 1000;
	return width * size / 1000;
}

function wrap(text: string, size: number, width: number, face: keyof typeof advances) {
	const lines: string[] = [];
	let line = "";
	for (const word of text.split(" ")) {
		const next = line ? line + " " + word : word;
		if (widthOf(next, size, face) <= width) {
			line = next;
			continue;
		}
		if (line) lines.push(line);
		line = "";
		for (const char of word) {
			if (widthOf(line + char, size, face) > width) {
				lines.push(line);
				line = "";
			}
			line += char;
		}
	}
	if (line) lines.push(line);
	return lines;
}

function limit(lines: string[], count: number, width: number, size: number, face: keyof typeof advances) {
	if (lines.length <= count) return lines;
	const last = Array.from(lines[count - 1]!);
	while (last.length && widthOf(last.join("") + "…", size, face) > width) last.pop();
	return [...lines.slice(0, count - 1), last.join("").trimEnd() + "…"];
}

function heading(title: string, width: number, illustrated: boolean) {
	// Prefer whole words. Let the longest titles use four lines before truncating.
	const words = title.split(" ");
	for (const size of illustrated ? [64, 60, 56, 52, 48, 44, 40, 36, 32] : [82, 74, 68, 62, 56, 50, 44, 38, 32]) {
		const longest = Math.max(...words.map(word => widthOf(word, size)));
		if (longest > width && size > 32) continue;
		let lines = wrap(title, size, width, "title");
		if (lines.length * size > 154 && size > 32) continue;
		// Balance the lines without splitting a word or adding another line.
		for (let w = width - 12; w >= longest && lines.length > 1; w -= 12) {
			const shorter = wrap(title, size, w, "title");
			if (shorter.length > lines.length) break;
			lines = shorter;
		}
		return { size, lines: limit(lines, 4, width, size, "title") };
	}
	throw new Error("Missing minimum title size");
}

const clean = (value: string) => value.normalize().replace(/\s+/gu, " ").trim();

export function layout(title: string, description: string, illustrated: boolean) {
	const width = illustrated ? 508 : 984;
	const head = heading(clean(title), width, illustrated);
	const body = clean(description.replace(/\[\[([^\]]+)\]\]/gu, "$1"));
	const size = illustrated ? 24 : 31;
	const step = size + 6;
	const count = Math.floor((284 - head.size * head.lines.length) / step);
	const lines = wrap(body === clean(title) ? "" : body.slice(0, 480), size, width, "body");
	return { head, body: { size, step, lines: limit(lines, count, width, size, "body") } };
}
