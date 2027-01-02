import type { Lang, WritingLang } from "../domain/types";

/** One text waiting for a translation, as the database hands it over. */
export interface TranslationJob {
	kind: "item" | "tasks" | "message" | "space" | "direct" | "expert";
	/** Id of the item, of the message, or a number that stands for the space. */
	target: string;
	from: WritingLang;
	to: Lang;
	/** When the original was written: a translation of an older one is thrown away. */
	sourceAt: string;
	fields: Record<string, string>;
}

/** Hands over the texts of the signed-in person, one at a time. */
export interface TranslationQueue {
	claim(): Promise<TranslationJob | null>;
	save(job: TranslationJob, fields: Record<string, string>): Promise<void>;
}

/** Translates the fields of a text. Null when the answer cannot be trusted. */
export type TranslationEngine = (job: TranslationJob) => Promise<Record<string, string> | null>;

/** Enough for a project, what it asks for, and a message. The next page goes on. */
const JOBS_PER_VISIT = 4;
/** Cloudflare stops what still runs 30 seconds after the answer. */
const TIME_FOR_NEW_JOBS = 8000;

/**
 * Translates what the visitor wrote and nobody translated yet. Runs after the
 * page is sent, so nobody waits for it. A failure is tried again at a later visit.
 */
export async function translateWaiting(queue: TranslationQueue, engine: TranslationEngine): Promise<void> {
	const start = Date.now();
	for (let count = 0; count < JOBS_PER_VISIT && Date.now() - start < TIME_FOR_NEW_JOBS; count++) {
		const job = await queue.claim();
		if (!job) return;
		const fields = await engine(job);
		if (!fields) return;
		await queue.save(job, fields);
	}
}
