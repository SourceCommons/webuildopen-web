import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ITEM_TYPES, isResource } from "~/lib/domain/types";
import { contrast } from "./contrast";

const css = readFileSync(join(import.meta.dirname, "../../app/styles.css"), "utf8");

/** The colours of `.tone-<name>`, whether alone or in a group of selectors. */
function tone(name: string) {
	const rule = new RegExp(`\\.tone-${name}\\b[^{}]*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
	return { text: /--tone: (#\w+)/.exec(rule)?.[1], tint: /--tint: (#\w+)/.exec(rule)?.[1] };
}

describe("the colour of tags", () => {
	it("keeps request titles readable on white and on the tag", () => {
		const { text, tint } = tone("missing");
		if (!text || !tint) throw new Error("No colour for missing");
		expect(text).toBe("#b94646");
		expect(contrast(text, tint)).toBeGreaterThan(4.5);
		expect(contrast(text, "#ffffff")).toBeGreaterThan(4.5);
	});

	it.each(["build", "closed"])("keeps the titles of a %s page readable too", (name) => {
		const { text, tint } = tone(name);
		if (!text || !tint) throw new Error(`No colour for ${name}`);
		expect(contrast(text, tint)).toBeGreaterThan(6);
		expect(contrast(text, "#ffffff")).toBeGreaterThan(6);
	});

	it.each(ITEM_TYPES.filter(type => !isResource(type)))("%s has its own, readable on the tag and on white", (name) => {
		const { text, tint } = tone(name);
		if (!text || !tint) throw new Error(`No colour for ${name}`);
		expect(contrast(text, tint)).toBeGreaterThan(6);
		expect(contrast(text, "#ffffff")).toBeGreaterThan(6);
	});
});
