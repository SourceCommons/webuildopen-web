import { z } from "zod";
import { DomainError } from "../domain/errors";
import {
	itemRatings, promptCard, promptPage, proRequest, proWaiting, type Rated, ratingNotice, type Ratings, reviewedProject,
} from "../domain/ratings";

const FILES = "prompt-files";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** A call to the database, as the adapter makes it: refusals are already explained. */
type Call = (name: string, parameters?: Record<string, unknown>) => Promise<unknown>;
/** The part of Supabase Storage used here. The access rules of the database decide there too. */
export interface FileStore {
	put(path: string, content: ReadableStream<Uint8Array>, size: number): Promise<boolean>;
	get(path: string): Promise<ReadableStream<Uint8Array> | null>;
	remove(paths: string[]): Promise<boolean>;
}

const target = (one: Rated) => ("prompt" in one ? { prompt: one.prompt, work: null } : { prompt: null, work: one.work });

export function supabaseRatings(call: Call, store: (bucket: string) => FileStore, signedIn: boolean, superadmin: boolean): Ratings {
	const files = store(FILES);
	/** A prompt deleted after a year leaves its files behind: nobody reads them, and superadmins clear them in passing. */
	const clearLostFiles = async () => {
		const lost = z.array(z.string()).parse(await call("lost_files"));
		if (lost.length && !(await files.remove(lost))) console.error("Clearing the files of deleted prompts failed.");
	};
	return {
		async prompts({ topics, own = false } = {}) {
			return z.array(promptCard).parse(await call("list_prompts", { topics: topics ?? null, own }));
		},
		async prompt(id) {
			return UUID.test(id) ? promptPage.nullable().parse(await call("read_prompt", { prompt: id })) : null;
		},
		async savePrompt(prompt, id) {
			return z.uuid().parse(await call("save_prompt", { target: id ?? null, entry: prompt }));
		},
		async deletePrompt(id) {
			const mine = z.array(z.string()).parse(await call("my_prompt_files", { target: id }));
			if (mine.length && !(await files.remove(mine))) throw new DomainError("error.files.remove");
			await call("delete_prompt", { target: id });
		},
		files: {
			async add(prompt, name, size, content) {
				const file = z.uuid().parse(await call("open_prompt_file", { target: prompt, file_name: name, bytes: size }));
				const path = `${prompt}/${file}`;
				try {
					if (!(await files.put(path, content, size))) throw new DomainError("error.files.lost");
					await call("close_prompt_file", { file });
				} catch (error) {
					// A file that stopped halfway leaves no trace, and no longer counts.
					await files.remove([path]).catch(() => false);
					await call("drop_prompt_file", { file }).catch(() => null);
					throw error instanceof DomainError ? error : new DomainError("error.files.lost");
				}
			},
			get: async (prompt, file) => (UUID.test(prompt) && UUID.test(file) ? files.get(`${prompt}/${file}`) : null),
			async remove(prompt, file) {
				if (!UUID.test(prompt) || !UUID.test(file)) throw new DomainError("error.item.unknown");
				if (!(await files.remove([`${prompt}/${file}`]))) throw new DomainError("error.files.remove");
				await call("drop_prompt_file", { file });
			},
		},
		async of(item) {
			return itemRatings.parse(await call("item_ratings", { work: item }));
		},
		async projects() {
			return z.array(reviewedProject).parse(await call("reviewed_projects"));
		},
		async call(item, wanted) {
			await call("call_reviews", { work: item, wanted });
		},
		async rate(one, entry) {
			await call("rate", { ...target(one), entry });
		},
		async remove(rating) {
			await call("unrate", { rating });
		},
		async share(rating, wanted) {
			await call("share_rating", { rating, wanted });
		},
		async news() {
			if (superadmin) await clearLostFiles();
			return z.array(ratingNotice).parse(await call("rating_news"));
		},
		pro: {
			async mine() {
				return signedIn ? proRequest.nullable().parse(await call("my_pro")) : null;
			},
			async join(answers) {
				await call("request_pro", { need: answers?.expertise ?? null, works: answers?.projects ?? null });
			},
			async leave() {
				await call("leave_pro");
			},
			async waitlist() {
				await clearLostFiles();
				return z.array(proWaiting).parse(await call("pro_waitlist"));
			},
		},
	};
}
