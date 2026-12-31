import { describe, expect, it } from "vitest";
import { ANIMALS, COLOURS, DRAWINGS, drawingLabel, drawingName, drawingNamed, drawingSeries, drawingSvg, picturePath } from "~/lib/domain/drawings";
import { drawingResponse } from "~/lib/http/drawings";
import { demoStateSchema, emptyDemoState } from "~/lib/session/demo-state";
import { contrast } from "./contrast";

const ALL = Array.from({ length: DRAWINGS }, (_, number) => number);

describe("drawings", () => {
	it("keep older demo cookies readable", () => {
		const state = demoStateSchema.parse({ ...emptyDemoState(), drawings: { ruth: 9999 } });
		expect(state.drawings?.ruth).toBe(9999 % DRAWINGS);
	});

	it("each have a name of their own: a colour, then an animal", () => {
		expect(drawingName(0)).toBe("BlueLupus");
		expect(new Set(ALL.map((number) => drawingName(number).toLowerCase())).size).toBe(DRAWINGS);
		for (const number of ALL) expect(drawingNamed(drawingName(number))).toBe(number);
		for (const { name } of ANIMALS) expect(name).toMatch(/^[A-Z][a-z]+$/);
	});

	it("hold nothing but a circle and an animal", () => {
		for (const { path } of ANIMALS) expect(path).toMatch(/^[Mm][-\d.\sMmLlHhVvCcSsQqTtAaZz]+$/);
		expect(new Set(ANIMALS.map(({ path }) => path)).size).toBe(ANIMALS.length);
		expect(drawingSvg(DRAWINGS - 1)).toMatch(/^<svg [^>]+><circle [^<>]+\/><path [^<>]+\/><\/svg>$/);
	});

	it.each(COLOURS)("%s lets the animal be seen", (_, paper, ink) => {
		expect(contrast(paper, ink)).toBeGreaterThan(3);
	});

	it("start with four, expand to sixteen, then show all available pairs exactly once", () => {
		const taken = new Set([0, 269, 2399]);
		const page = (series: number) => drawingSeries(42, series, taken).drawings;
		expect(page(0)).toHaveLength(4);
		expect(page(0)[0]).toBe(42);
		expect(page(1).slice(0, 4)).toEqual(page(0));
		expect(page(1)).toHaveLength(16);
		expect(new Set([...page(1), ...page(2)]).size).toBe(32);
		const all = ALL.slice(0, DRAWINGS / 16).flatMap((i) => page(i + 1));
		expect(all.toSorted((a, b) => a - b)).toEqual(ALL.filter((n) => !taken.has(n)));
		expect(page(DRAWINGS / 16 + 1)).toEqual(page(1));
		expect(drawingSeries(42, 0, new Set(ALL))).toMatchObject({ drawings: [], more: false });
		expect(drawingSeries(42, 0, new Set([42])).drawings).not.toContain(42);
	});

	it("describe every animal and colour in both languages", () => {
		for (const lang of ["fr", "en"] as const) {
			const labels = ALL.map((n) => drawingLabel(n, lang));
			expect(new Set(labels).size).toBe(DRAWINGS);
			expect(labels.join(" ")).not.toContain("undefined");
		}
	});

	it("are found by their name only", () => {
		expect(drawingResponse("/drawings/BlueLupus.svg")?.headers.get("Content-Type")).toBe("image/svg+xml");
		for (const path of ["/drawings/12.svg", "/drawings/BlueNothing.svg", "/drawings/"]) expect(drawingResponse(path)).toBeNull();
	});

	it("give way to a photo, unless one was picked", () => {
		const ruth = { id: "ruth", hasPhoto: true, photoVersion: null, drawing: null, ownDrawing: 0 };
		expect(picturePath(ruth)).toBe("/photos/ruth");
		expect(picturePath({ ...ruth, photoVersion: "0a1b2c3d" })).toBe("/photos/ruth?v=0a1b2c3d");
		expect(picturePath({ ...ruth, drawing: 1 })).toBe("/drawings/CoralLupus.svg?v=2");
		expect(picturePath({ ...ruth, hasPhoto: false })).toBe("/drawings/BlueLupus.svg?v=2");
	});
});
