import { linkedAccounts } from "../auth/identities";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { z } from "zod";
import { isGithubToken, readGithubRepositories } from "./github";
import type { OwnRepositories, OwnRepository } from "./types";

const rowSchema = z.object({
	updated_at: z.string(),
	repositories: z.array(z.object({
		name: z.string(), url: z.string(), description: z.string(), license: z.string().nullable(),
		pushedAt: z.string().optional(), organization: z.boolean().optional(),
		language: z.string().optional(), topics: z.array(z.string()).optional(),
	})),
}).nullable();

const FRESH_FOR = 5 * 60_000;
/** How long a page, or a sign-in, waits for GitHub. */
const PATIENCE = { page: 1500, signIn: 4000 };

async function save(client: SupabaseClient, userId: string, repositories: OwnRepository[]): Promise<void> {
	const { error } = await client.from("github_repositories")
		.upsert({ profile_id: userId, repositories, updated_at: new Date().toISOString() });
	if (error) console.error(`Keeping the list of repositories failed: ${error.code}`);
}

/**
 * Called at sign-in, the only moment when GitHub hands over a token. The list is
 * kept, never the token.
 */
export async function rememberRepositories(client: SupabaseClient, user: User, token: unknown): Promise<void> {
	if (!isGithubToken(token)) return;
	const login = linkedAccounts(user).find(one => one.provider === "github")?.handle;
	const found = await readGithubRepositories({ token, login }, PATIENCE.signIn);
	if (found) await save(client, user.id, found);
}

export function createSupabaseRepositories(client: SupabaseClient, userId: string | null): OwnRepositories {
	return {
		async list(refresh) {
			if (!userId) return [];
			const { data, error } = await client.from("github_repositories").select("repositories, updated_at").maybeSingle();
			if (error) console.error(`Reading the list of repositories failed: ${error.code}`);
			const kept = rowSchema.safeParse(data).data ?? null;
			if (kept && (!refresh || Date.now() - Date.parse(kept.updated_at) < FRESH_FOR)) return kept.repositories;

			// The session keeps the token for an hour. After that, GitHub still answers
			// anyone about public repositories, when it is not too busy.
			const { data: { session } } = await client.auth.getSession();
			const token: unknown = session?.provider_token;
			const user = isGithubToken(token) ? session?.user : (await client.auth.getUser()).data.user;
			const login = user?.id === userId ? linkedAccounts(user).find(one => one.provider === "github")?.handle : null;
			const who = isGithubToken(token) ? { token, login } : login ? { login } : null;
			const found = who && (await readGithubRepositories(who, PATIENCE.page, fetch, kept?.repositories));
			const list = found ?? kept?.repositories ?? [];
			// Saved even when GitHub did not answer, so that the next page does not wait again.
			if (found || kept) await save(client, userId, list);
			return list;
		},
	};
}
