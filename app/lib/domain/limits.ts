/** Maximum lengths, checked on the server here and again in the database. */
export const LIMITS = {
	title: 80,
	summary: 320,
	reportReason: 160,
	body: 4000,
	listField: 1000,
	message: 2000,
	url: 300,
	license: 60,
	query: 200,
	/** A photo as it is sent, before the site makes it small. */
	photoBytes: 5 * 1024 * 1024,
} as const;

/** The demo keeps everything in one cookie, so its texts are shorter. */
export const DEMO_LIMITS = {
	...LIMITS,
	title: 60,
	body: 400,
	listField: 200,
	message: 280,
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
	[K in "title" | "summary" | "body" | "listField" | "message" | "url" | "license" | "query"]: number;
};
