import { resolveTags } from "../app/lib/wikidata.server";
import { createClient } from "@supabase/supabase-js";
import type { Config } from "../app/lib/config";
import { LIMITS } from "../app/lib/domain/limits";
import { agentInput, readDraft } from "../app/lib/http/agent-drafts";

function answer(status: number, result: object) {
	return Response.json(result, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

/** Dedicated bearer-only endpoint. Never forward the caller's cookies or use a privileged key. */
export async function receiveDraft(request: Request, config: Config) {
	if (config.mode !== "supabase") return answer(404, { error: "unavailable" });
	if (request.method !== "POST") return answer(405, { error: "POST required" });
	const token = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get("Authorization") ?? "")?.[1];
	if (!token) return answer(401, { error: "invalid key" });
	if (!/^application\/json(;|$)/i.test(request.headers.get("Content-Type") ?? "")) return answer(415, { error: "JSON required" });
	const size = Number(request.headers.get("Content-Length"));
	if (!size || size > 432768 || request.headers.has("Content-Encoding")) return answer(413, { error: "expected 1 to 32768 bytes" });
	const input = agentInput.safeParse(await request.json().catch(() => null));
	if (!input.success) return answer(400, { error: "invalid draft", fields: input.error.issues.map(i => i.path.join(".")) });
	const { image, ...fields } = input.data;
	if (new TextEncoder().encode(JSON.stringify(fields)).length > 32768) return answer(413, { error: "draft too large" });
	const form = new FormData();
	for (const [name, value] of Object.entries(fields)) form.set(name, Array.isArray(value) ? value.join(", ") : value);
	const draft = readDraft(form, input.data.kind, LIMITS);
	if (draft.errors) return answer(400, { error: "invalid draft", fields: draft.errors });
	if (!fields.tags) draft.value.tags = undefined;
	if (draft.value.tags?.length) {
		const details = await resolveTags(draft.value.tags);
		if (!details) return answer(400, { error: "invalid tags" });
		draft.value.tagDetails = details;
	}
	const client = createClient(config.supabaseUrl, config.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
	const { data, error } = await client.rpc("submit_agent_draft", { token, draft: image ? { ...draft.value, image } : draft.value });
	if (error?.code === "42501") return answer(401, { error: "invalid key" });
	if (error?.message === "error.too_fast") return answer(429, { error: "inbox full" });
	if (error) return answer(503, { error: "delivery failed" });
	return answer(201, { id: data, status: "draft" });
}
