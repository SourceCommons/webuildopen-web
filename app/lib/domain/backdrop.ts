import { DomainError } from "./errors";
import { LIMITS } from "./limits";

/**
 * Cleans the SVG that stands behind the title of a group build. The file is read again from
 * scratch: only the drawing elements and attributes listed here are written back. What
 * could run, move or call another address never leaves this function.
 */

const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "use"]);
const ELEMENTS = new Set([
	...SHAPES, "svg", "g", "defs", "symbol", "tspan", "style", "linearGradient", "radialGradient", "stop", "clipPath", "mask", "pattern", "marker",
	"filter", "feBlend", "feColorMatrix", "feComponentTransfer", "feComposite", "feDropShadow", "feFlood", "feFuncA", "feFuncB", "feFuncG",
	"feFuncR", "feGaussianBlur", "feMerge", "feMergeNode", "feMorphology", "feOffset", "feTurbulence",
]);
/** Kept for what they hold. */
const GROUPS = new Set(["a", "switch"]);

const ATTRIBUTES = new Set([
	"id", "class", "style", "d", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "width", "height", "points", "dx", "dy",
	"transform", "viewBox", "preserveAspectRatio", "pathLength", "offset", "href", "rotate", "textLength", "lengthAdjust",
	"gradientUnits", "gradientTransform", "spreadMethod", "clipPathUnits", "maskUnits", "maskContentUnits",
	"patternUnits", "patternContentUnits", "patternTransform", "markerWidth", "markerHeight", "markerUnits", "refX", "refY", "orient",
	"filterUnits", "primitiveUnits", "in", "in2", "result", "stdDeviation", "mode", "operator", "values", "type", "k1", "k2", "k3", "k4",
	"radius", "baseFrequency", "numOctaves", "seed", "stitchTiles", "tableValues", "slope", "intercept", "amplitude", "exponent",
	"fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit",
	"stroke-dasharray", "stroke-dashoffset", "opacity", "color", "display", "visibility", "overflow", "clip-path", "clip-rule", "mask", "filter",
	"stop-color", "stop-opacity", "flood-color", "flood-opacity", "marker-start", "marker-mid", "marker-end", "mix-blend-mode", "isolation",
	"paint-order", "vector-effect", "shape-rendering", "color-interpolation-filters", "font-family", "font-size", "font-weight", "font-style",
	"letter-spacing", "word-spacing", "text-anchor", "dominant-baseline",
]);

interface Node {
	name: string;
	attributes: Map<string, string>;
	children: (Node | string)[];
}

const MAX_DEPTH = 100;
/** How much a browser may have to draw once every reference is followed. */
const MAX_DRAWN = 60_000;

const refuse = (): never => {
	throw new DomainError("error.backdrop");
};

const TAG = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
const ATTRIBUTE = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/g;
/** The declaration, comments and a plain document type. One that declares entities is refused below. */
const ASIDE = /<\?[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE[^[>]*>/iy;
const CDATA = /<!\[CDATA\[([\s\S]*?)\]\]>/y;
const TEXT = /[^<]+/y;

const ENTITIES = new Map([["amp", "&"], ["lt", "<"], ["gt", ">"], ["quot", '"'], ["apos", "'"]]);
const decode = (text: string) => text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w*));?/gi, (_raw, hex, decimal, name) => {
	if (name) return ENTITIES.get(name) ?? refuse();
	const code = hex ? Number.parseInt(hex, 16) : Number(decimal);
	if (code === 9 || code === 10 || code === 13) return " ";
	return code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : refuse();
});
const encode = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** Every address must stay inside the file. A backslash could hide another one. */
function isContained(value: string): boolean {
	return !/\\|@import|javascript:|expression\s*\(|image-set|src\s*\(|<|-moz-binding/i.test(value)
		&& [...value.matchAll(/url\s*\(\s*["']?\s*(.)/gi)].every(([, first]) => first === "#");
}

/** The database reads the file as text: an address inside the drawing is written without its optional quotes. */
const unquoted = (value: string) => value.replace(/url\(\s*(["'])\s*(#[^"')\s]+)\s*\1\s*\)/gi, "url($2)");

function readAttributes(raw: string): Map<string, string> {
	const attributes = new Map<string, string>();
	for (const [, typed = "", double, single] of raw.matchAll(ATTRIBUTE)) {
		const name = typed === "xlink:href" ? "href" : typed;
		const value = decode(double ?? single ?? "").replace(/\s+/g, " ").trim();
		if (!ATTRIBUTES.has(name) || attributes.has(name) || !isContained(value)) continue;
		if (name === "href" && !/^#[^\s"']+$/.test(value)) continue;
		attributes.set(name, unquoted(value));
	}
	return attributes;
}

/** A strict reader: a file that is not well formed is refused rather than guessed. */
function read(text: string): Node {
	const root: Node = { name: "", attributes: new Map(), children: [] };
	const open: { node: Node | null; typed: string }[] = [{ node: root, typed: "" }];
	let at = 0;
	const next = (pattern: RegExp) => {
		pattern.lastIndex = at;
		const found = pattern.exec(text);
		if (found) at = pattern.lastIndex;
		return found;
	};
	while (at < text.length) {
		const parent = open.at(-1)?.node;
		const words = next(TEXT)?.[0] ?? next(CDATA)?.[1];
		if (words !== undefined) {
			if (parent && ["style", "text", "tspan"].includes(parent.name)) parent.children.push(words);
			continue;
		}
		if (next(ASIDE)) continue;
		const [, closing, typed = "", raw = "", alone] = next(TAG) ?? refuse();
		if (closing) {
			if (open.length < 2 || open.pop()?.typed !== typed) refuse();
			continue;
		}
		const name = typed.replace(/^svg:/, "");
		// A photo inside the drawing would be lost without a word: better to say so.
		if (name === "image") refuse();
		const isGroup = GROUPS.has(name);
		const node: Node | null = !parent || (!isGroup && !ELEMENTS.has(name)) ? null
			: { name: isGroup ? "g" : name, attributes: readAttributes(raw), children: [] };
		if (node) parent?.children.push(node);
		if (!alone) open.push({ node, typed });
		if (open.length > MAX_DEPTH) refuse();
	}
	const [svg, ...others] = root.children;
	if (open.length !== 1 || others.length > 0 || !svg || typeof svg === "string" || svg.name !== "svg") return refuse();
	return svg;
}

/** Follows every reference, so that a small file cannot ask for millions of shapes. */
function checkWeight(svg: Node): void {
	const byId = new Map<string, Node>();
	const index = (node: Node) => {
		const id = node.attributes.get("id");
		if (id && !byId.has(id)) byId.set(id, node);
		for (const child of node.children) if (typeof child !== "string") index(child);
	};
	index(svg);
	const weights = new Map<Node, number>();
	const visiting = new Set<Node>();
	const weigh = (node: Node): number => {
		const known = weights.get(node);
		if (known !== undefined) return known;
		if (visiting.has(node)) return refuse();
		visiting.add(node);
		let weight = SHAPES.has(node.name) ? 1 : 0;
		for (const [name, value] of node.attributes) {
			const targets = name === "href" ? [value.slice(1)] : [...value.matchAll(/url\(\s*["']?#([^"')\s]+)/gi)].map(([, id = ""]) => id);
			for (const id of targets) {
				const target = byId.get(id);
				if (target) weight += weigh(target);
			}
		}
		for (const child of node.children) if (typeof child !== "string") weight += weigh(child);
		visiting.delete(node);
		weights.set(node, weight);
		if (weight > MAX_DRAWN) refuse();
		return weight;
	};
	if (weigh(svg) === 0) refuse();
}

function write({ name, attributes, children }: Node): string {
	const inner = name === "style" ? styleSheet(children.join("")) : children.map((child) => (typeof child === "string" ? encode(decode(child)) : write(child))).join("");
	const written = [...attributes].map(([key, value]) => ` ${key}="${encode(value)}"`).join("");
	return inner ? `<${name}${written}>${inner}</${name}>` : `<${name}${written}/>`;
}

/** The classes that drawing software writes. Fonts are left out: an image cannot load them. */
function styleSheet(text: string): string {
	const rules = decode(text).replace(/\s+/g, " ").replace(/\/\*[\s\S]*?\*\//g, "").replace(/@font-face\s*\{[^}]*\}/gi, "").replace(/@charset[^;]*;/gi, "").trim();
	if (!isContained(rules) || /@(?!media)/.test(rules)) refuse();
	return encode(unquoted(rules)).replaceAll("&gt;", ">").replaceAll("&quot;", '"');
}

const length = (value: string | undefined) => {
	const size = /^(\d+(?:\.\d+)?)(?:px|pt|mm|cm|in)?$/.exec(value ?? "")?.[1];
	return size ? Number(size) : 0;
};

export function cleanBackdrop(bytes: Uint8Array): string {
	if (bytes.length > LIMITS.backdropBytes) throw new DomainError("error.backdrop.heavy");
	let text: string;
	try {
		text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch {
		return refuse();
	}
	const svg = read(text);
	// The frame gives the proportions. The page decides of the size.
	const size = [length(svg.attributes.get("width")), length(svg.attributes.get("height"))];
	const frame = (svg.attributes.get("viewBox") ?? `0 0 ${size.join(" ")}`).split(/[\s,]+/).map(Number);
	if (frame.length !== 4 || !frame.every(Number.isFinite) || !(frame[2]! > 0) || !(frame[3]! > 0)) refuse();
	for (const name of ["width", "height", "x", "y", "preserveAspectRatio"]) svg.attributes.delete(name);
	svg.attributes.set("viewBox", frame.join(" "));
	checkWeight(svg);
	const clean = write(svg).replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
	if (new TextEncoder().encode(clean).length > LIMITS.backdropBytes) throw new DomainError("error.backdrop.heavy");
	return clean;
}
