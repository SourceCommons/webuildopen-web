import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { LANGS, WRITING_LANGS } from "../domain/types";
import type { TranslationJob, TranslationQueue } from "./jobs";

const jobSchema = z.object({
	kind: z.enum(["item", "tasks", "message", "space", "direct"]), target: z.string(), lang: z.enum(LANGS), source_lang: z.enum(WRITING_LANGS),
	source_at: z.string(), fields: z.record(z.string(), z.string()),
}).nullable().transform((row): TranslationJob | null => row && {
	kind: row.kind, target: row.target, from: row.source_lang, to: row.lang, sourceAt: row.source_at, fields: row.fields,
});

/** The database picks the text, counts what is spent, and checks what comes back. */
export function createSupabaseQueue(client: SupabaseClient, notify?: (account: string) => void): TranslationQueue {
	return {
		async claim() {
			const { data, error } = await client.rpc("claim_translation");
			if (error) throw new Error(`Asking for a text to translate failed: ${error.code}`);
			return jobSchema.parse(data);
		},
		async save({ kind, target, to, sourceAt }, fields) {
			const { data, error } = await client.rpc("save_translation", { kind, target, lang: to, source_at: sourceAt, fields });
			if (error) throw new Error(`Saving a translation failed: ${error.code}`);
			if (data && kind === "direct" && notify) {
				const { data: participants } = await client.from("direct_messages").select("recipient,sender").eq("id", target).maybeSingle();
				if (participants) {
					notify(participants.recipient);
					notify(participants.sender);
				}
			}
		},
	};
}
