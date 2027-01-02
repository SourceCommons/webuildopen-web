import type { DemoState } from "~/lib/session/demo-state";

/** Invented prompts and notes, only for the demo that runs on one's own computer. */
export const DEMO_PROMPTS: NonNullable<DemoState["prompts"]> = [
	{
		id: "00000000-0000-4000-8000-0000000000a1", by: "ruth", at: 1_798_540_000, audience: "everyone", lang: "en", tags: ["Q47307"],
		title: "Read a parish register",
		body: "You read handwritten parish registers from the 1700s.\nTranscribe the page line by line and keep the original spelling.\nWrite [illegible] when you cannot read a word.\nThen list each person with their role, and quote the line that proves it.",
	},
];

export const DEMO_RATINGS: NonNullable<DemoState["ratings"]> = [
	{
		id: "00000000-0000-4000-8000-0000000000b1", on: "00000000-0000-4000-8000-0000000000a1", by: "emile", at: 1_798_560_000, stars: 4, lang: "fr",
		body: "Il faut garder les noms originaux.",
	},
];
