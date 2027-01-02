import { z } from "zod";
import { WRITING_LANGS } from "./types";

/** Who a prompt is for. Everyone: a public page. Experts: private, part of the Pro offer. */
export const AUDIENCES = ["everyone", "experts"] as const;
export type Audience = (typeof AUDIENCES)[number];

const MB = 1024 * 1024;
/** The database checks these again. `total` counts every prompt for the same audience. */
export const FILE_LIMITS = {
	everyone: { files: 3, each: 10 * MB, prompt: 10 * MB, total: 10 * MB },
	experts: { files: 10, each: 50 * MB, prompt: 100 * MB, total: 1024 * MB },
} as const satisfies Record<Audience, { files: number; each: number; prompt: number; total: number }>;
export const FILE_TYPES = ["png", "jpg", "jpeg", "webp", "gif", "pdf", "txt", "md", "csv", "json", "docx", "xlsx", "pptx", "odt", "ods", "odp"] as const;
/** The images a browser may show in the page. Anything else is only downloaded. */
export const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
export const extensionOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";

/** The price of the Pro offer each month, in each currency. */
export const PRO_PRICES = { CAD: 4.99, USD: 3.99, EUR: 3.99 } as const;

const lang = z.enum(WRITING_LANGS);
const count = z.coerce.number().int();
const average = z.coerce.number().nullable();

export const promptCard = z.object({
	id: z.string(), by: z.string(), audience: z.enum(AUDIENCES), lang, title: z.string(), excerpt: z.string(),
	translated: z.object({ to: lang, title: z.string() }).nullable(), tags: z.array(z.string()), at: z.string(), count, average,
});
export const rating = z.object({
	id: z.string(), by: z.string(), stars: z.number().int().min(1).max(5).nullable(), body: z.string(), lang,
	translated: z.object({ to: lang, body: z.string() }).nullable(),
	/** Written by a verified expert, for the person who asked and whoever they share it with. */
	expert: z.boolean(), shown: z.boolean(), at: z.string(), edited: z.boolean(), mine: z.boolean(),
});
export const promptFile = z.object({ id: z.string(), name: z.string(), size: z.coerce.number() });
export const promptPage = promptCard.extend({
	body: z.string(), edited: z.boolean(), sharesFiles: z.boolean(), mine: z.boolean(),
	files: z.array(promptFile), ratings: z.array(rating),
});
/** `asksExpert`: this reader is a verified expert, and the review will be private. */
export const itemRatings = z.object({ open: z.boolean(), asksExpert: z.boolean(), ratings: z.array(rating) });
export const reviewedProject = z.object({ id: z.string(), count, average });
export const ratingNotice = z.object({
	id: z.string(), by_name: z.string(), stamp: z.string(), prompt: z.string().nullable(), title: z.string(), work: z.string().nullable(),
});
export const proRequest = z.object({ expertise: z.string(), projects: z.array(z.string()) });
export const proWaiting = proRequest.extend({
	id: z.string(), page: z.string().nullable(), name: z.string(), email: z.string().nullable(), at: z.string(), prompts: count,
});

export type PromptCard = z.infer<typeof promptCard>;
export type PromptPage = z.infer<typeof promptPage>;
export type PromptFile = z.infer<typeof promptFile>;
export type Rating = z.infer<typeof rating>;
export type ItemRatings = z.infer<typeof itemRatings>;
export type ProRequest = z.infer<typeof proRequest>;

export interface NewPrompt extends Pick<PromptPage, "audience" | "lang" | "title" | "body" | "tags" | "sharesFiles" | "translated"> {}
/** `expert`: the page said that this review is private. It is then refused rather than published. */
export type NewRating = Pick<Rating, "stars" | "body" | "lang" | "translated"> & { expert?: boolean };
/** What is rated: a prompt, or the page of a project. */
export type Rated = { prompt: string } | { work: string };

export interface Ratings {
	/** Public prompts, newest first, and the ones an expert may read. `own` lists one's own instead. */
	prompts(filter?: { topics?: string[]; own?: boolean }): Promise<PromptCard[]>;
	/** Null when it does not exist, or is not for this reader. */
	prompt(id: string): Promise<PromptPage | null>;
	savePrompt(prompt: NewPrompt, id?: string): Promise<string>;
	/** Deletes it with its files and its ratings. */
	deletePrompt(id: string): Promise<void>;
	/** The demo keeps no file. */
	files?: {
		add(prompt: string, name: string, size: number, content: ReadableStream<Uint8Array>): Promise<void>;
		get(prompt: string, file: string): Promise<ReadableStream<Uint8Array> | null>;
		remove(prompt: string, file: string): Promise<void>;
	};
	of(item: string): Promise<ItemRatings>;
	/** The projects that ask for reviews, newest first. */
	projects(): Promise<z.infer<typeof reviewedProject>[]>;
	call(item: string, wanted: boolean): Promise<void>;
	/** One rating for each person: writing again changes it. */
	rate(target: Rated, entry: NewRating): Promise<void>;
	remove(rating: string): Promise<void>;
	/** An expert review becomes readable by the other people who have Pro, or private again. */
	share(rating: string, wanted: boolean): Promise<void>;
	news(): Promise<z.infer<typeof ratingNotice>[]>;
	pro: {
		mine(): Promise<ProRequest | null>;
		/** Left out, an answer stays as it was. */
		join(answers?: ProRequest): Promise<void>;
		leave(): Promise<void>;
		/** Only for superadmins. Also clears the files that deleted prompts left behind. */
		waitlist(): Promise<z.infer<typeof proWaiting>[]>;
	};
}

/** The mean of the stars that were given, and how many people gave each number. */
export function tally(ratings: Pick<Rating, "stars">[]) {
	const given = ratings.flatMap(({ stars }) => stars ?? []);
	return {
		count: given.length,
		average: given.length ? given.reduce((sum, one) => sum + one, 0) / given.length : null,
		/** From five stars to one. */
		bins: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: given.filter((one) => one === stars).length })),
	};
}
