import animals from "~/content/animals.json";
import type { Lang, Profile } from "./types";

/**
 * The silhouettes come from PhyloPic (phylopic.org), all free of rights: CC0 or public
 * domain. "source" is the number of the image there. The name is in Latin, in one word.
 *
 * A drawing is a number: the animal, then the colour. The order never changes.
 */
export const ANIMALS = animals;

/** The background, then the animal: always light on dark or dark on light, from one family. */
export const COLOURS = [
	["Blue", "#2456d6", "#dfe9ff"], ["Coral", "#ff7a66", "#5c1220"], ["Green", "#1f8a4c", "#dcf7e3"],
	["Violet", "#6a3fc4", "#ece2ff"], ["Amber", "#ffb52e", "#5a2c00"], ["Teal", "#0c7c84", "#d6f6f4"],
	["Pink", "#ff9ec4", "#6b1140"], ["Olive", "#7a7f22", "#f6f5cf"], ["Navy", "#17275c", "#c9d7ff"],
	["Orange", "#e25a0a", "#fff0dc"], ["Mint", "#9fe3c4", "#0c4a3c"], ["Plum", "#7b2360", "#fbdcee"],
	["Sky", "#8ecbf7", "#103a70"], ["Red", "#d5303a", "#ffe3dd"], ["Lemon", "#ffe054", "#574300"],
	["Lilac", "#c9b3f5", "#3c1f78"], ["Copper", "#a9552b", "#ffe6d3"], ["Lime", "#b9db4a", "#2c4708"],
	["Ruby", "#9c1436", "#ffd9de"], ["Sand", "#e8d3ac", "#5e3d17"],
] as const;

/** Number of distinct animal and colour pairs. */
export const DRAWINGS = ANIMALS.length * COLOURS.length;

function parts(number: number) {
	const animal = ANIMALS[Math.floor(number / COLOURS.length)];
	const colour = COLOURS[number % COLOURS.length];
	if (!animal || !colour) throw new RangeError(`No drawing ${number}`);
	return { animal, colour };
}

/** "BlueLupus": the colour in English, the animal in Latin. */
export function drawingName(number: number): string {
	const { animal, colour } = parts(number);
	return colour[0] + animal.name;
}

const NUMBERS = new Map(Array.from({ length: DRAWINGS }, (_, number) => [drawingName(number), number]));

/** The drawing of this name, or undefined. */
export const drawingNamed = (name: string): number | undefined => NUMBERS.get(name);

/** The animal on a disc, with space around the silhouette. */
export function drawingSvg(number: number): string {
	const { animal, colour: [, paper, ink] } = parts(number);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><circle cx="48" cy="48" r="48" fill="${paper}"/><path transform="translate(9.6 9.6) scale(.8)" fill="${ink}" d="${animal.path}"/></svg>`;
}

/** Eleven animals and seven colours further each time, to show all kinds of them. */
const STEP = 11 * COLOURS.length + 7;

/** Expand the first four in place, then turn pages until every free drawing has appeared. */
export function drawingSeries(start: number, asked: number, taken: ReadonlySet<number>) {
	const free = [];
	for (let index = 0; index < DRAWINGS; index++) {
		const number = (start + index * STEP) % DRAWINGS;
		if (!taken.has(number)) free.push(number);
	}
	const pages = Math.max(1, Math.ceil(free.length / 16));
	const series = Number.isSafeInteger(asked) && asked > 0 ? (asked - 1) % pages + 1 : 0;
	const offset = Math.max(0, series - 1) * 16;
	const drawings = free.slice(offset, offset + (series ? 16 : 4));
	return { drawings, series, more: free.length > drawings.length };
}

const BACKGROUNDS = {
	fr: ["bleu", "corail", "vert", "violet", "ambre", "bleu canard", "rose", "vert olive", "bleu marine", "orange",
		"vert menthe", "prune", "bleu ciel", "rouge", "jaune citron", "lilas", "cuivre", "vert citron", "rubis", "sable"],
	en: ["blue", "coral", "green", "violet", "amber", "teal", "pink", "olive", "navy", "orange",
		"mint", "plum", "sky blue", "red", "lemon yellow", "lilac", "copper", "lime", "ruby", "sand"],
};

export function drawingLabel(number: number, lang: Lang): string {
	const { animal } = parts(number);
	const background = BACKGROUNDS[lang][number % COLOURS.length];
	return lang === "fr" ? `${animal.fr} sur fond ${background}` : `${animal.en} on ${background}`;
}

export const drawingPath = (number: number): string => `/drawings/${drawingName(number)}.svg?v=2`;
export const photoPath = ({ id, photoVersion }: Pick<Profile, "id" | "photoVersion">): string =>
	`/photos/${encodeURIComponent(id)}${photoVersion ? `?v=${photoVersion}` : ""}`;

/** The picture shown next to what someone writes. */
export function picturePath(
	{ id, hasPhoto, photoVersion, drawing, ownDrawing }: Omit<Profile, "name" | "itemId">,
): string {
	if (drawing === null && hasPhoto) return photoPath({ id, photoVersion });
	return drawingPath(drawing ?? ownDrawing);
}
