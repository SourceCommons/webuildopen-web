/** Maximum lengths, checked on the server here and again in the database. */
export const LIMITS = {
	title: 80,
	summary: 320,
	reportReason: 160,
	body: 4000,
	listField: 2000,
	goal: 200,
	/** The sentence under the name of a community. */
	sentence: 200,
	message: 2000,
	prompt: 8000,
	url: 300,
	license: 60,
	query: 200,
	/** A photo as it is sent, before the site makes it small. */
	photoBytes: 5 * 1024 * 1024,
	/** The drawing behind the title of a group build. */
	backdropBytes: 500_000,
} as const;

/** The demo keeps everything in one cookie, so its texts are shorter. */
export const DEMO_LIMITS = {
	...LIMITS,
	title: 60,
	body: 400,
	listField: 200,
	message: 280,
	prompt: 400,
	url: 160,
	/** Submissions of the add page. */
	additions: 3,
	messages: 5,
	edits: 3,
	links: 12,
	reports: 10,
	/** Browsers drop cookies above 4096 bytes, name and attributes included. */
	cookieBytes: 3800,
} as const;

export type TextLimits = {
	[K in "title" | "summary" | "body" | "listField" | "goal" | "message" | "prompt" | "url" | "license" | "query"]: number;
};

/** A translation can take more room than the form used to write the original. */
export function translationLimits(limits: TextLimits): TextLimits {
	return { ...limits, title: limits.title * 2, summary: limits.summary * 2, goal: limits.goal * 2,
		body: limits.body * 2, listField: limits.listField * 2 };
}
