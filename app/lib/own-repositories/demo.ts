import type { OwnRepositories } from "./types";

/** Invented repositories, so that the list can be tried. Nothing is asked to GitHub. */
export const demoRepositories: OwnRepositories = {
	async list() {
		return [
			{
				name: "exemple/carnet-de-terrain", url: "https://github.com/exemple/carnet-de-terrain",
				description: "Noter les oiseaux vus pendant une balade", license: "MIT",
			},
			{
				name: "exemple/old-letters", url: "https://github.com/exemple/old-letters",
				description: "Read and sort the letters of your family", license: null,
			},
		];
	},
};
