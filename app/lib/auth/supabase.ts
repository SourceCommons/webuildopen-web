import { linkedAccounts } from "./identities";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Config } from "../config";
import { rememberRepositories } from "../own-repositories/supabase";
import { PROFILE_COLUMNS, profileRows } from "../repository/supabase-rows";
import { DomainError } from "../domain/errors";
import { type Auth, SIGN_IN_METHODS } from "./types";

const TOO_FAST = new Set(["over_email_send_rate_limit", "over_request_rate_limit"]);

/** What Supabase says is switched on in its dashboard. Public, like the key. */
const settingsSchema = z.object({ external: z.record(z.string(), z.boolean()) });

/** Google, GitHub, X, LinkedIn and email links, through Supabase Auth. */
export function createSupabaseAuth(
	client: SupabaseClient,
	{ supabaseUrl, supabaseKey, signInWithX }: Extract<Config, { mode: "supabase" }>,
	origin: string,
	/** A link callback must not replace the current browser session before it is verified. */
	linkClient: () => { client: SupabaseClient; accept: () => void },
): Auth {
	// Exactly the address allowed in the Supabase dashboard, without parameters.
	const callback = `${origin}/auth/callback`;
	let accountEmail: string | null = null;

	async function accounts(userId: string) {
		const { data, error } = await client.auth.getUser();
		return !error && data.user?.id === userId ? linkedAccounts(data.user) : null;
	}

	return {
		linkedAccounts: accounts,
		async startLink(provider, userId) {
			const current = await accounts(userId);
			if (!current || current.some((one) => one.provider === provider)) throw new DomainError("error.link_account");
			const { data, error } = await client.auth.linkIdentity({
				provider, options: { scopes:provider==="linkedin_oidc" ? "openid profile email" : undefined, redirectTo: callback, skipBrowserRedirect: true },
			});
			if (error || !data.url) throw new DomainError("error.link_account");
			return data.url;
		},
		async finishLink(url, provider, userId) {
			const code = url.searchParams.get("code");
			if (!code || url.searchParams.has("error")) return false;
			const staged = linkClient();
			const flowId = url.searchParams.get("sb_flow_id");
			const { data, error } = await staged.client.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
			if (error || data.user?.id !== userId || !linkedAccounts(data.user).some((one) => one.provider === provider)) return false;
			staged.accept();
			if (provider === "github") {
				await rememberRepositories(staged.client, data.user, data.session.provider_token).catch(() =>
					console.error("Could not refresh the list of public repositories."));
			}
			return true;
		},
		async currentUser() {
			// Checks the signature. getSession() would only read the cookie.
			const { data } = await client.auth.getClaims();
			accountEmail = null;
			if (!data) return null;
			const [{ data: profile, error }, role] = await Promise.all([
				client.from("profiles").select(PROFILE_COLUMNS).eq("id", data.claims.sub).maybeSingle(),
				client.from("superadmins").select("profile_id").maybeSingle(),
			]);
			if (error) throw new Error(`Reading the profile failed: ${error.code} ${error.message}`);
			if (!profile) return null;
			accountEmail = data.claims.email ?? null;
			const user = profileRows.parse([profile])[0];
			return user ? { ...user, superadmin: !!role.data } : null;
		},
		accountEmail: () => accountEmail,

		async methods() {
			// A button only shows once its provider is set up, never before.
			try {
				const answer = await fetch(`${supabaseUrl}/auth/v1/settings`, {
					headers: { apikey: supabaseKey }, signal: AbortSignal.timeout(5000),
				});
				if (!answer.ok) throw new Error();
				const { external } = settingsSchema.parse(await answer.json());
				// Supabase leaves X (OAuth 2.0) out of this list.
				return SIGN_IN_METHODS.filter((method) => method === "x" ? signInWithX : external[method]);
			} catch {
				console.error("Sign-in settings unavailable.");
				return [];
			}
		},

		async startSignIn({ method, email }) {
			if (method === "email") {
				if (!email) throw new DomainError("error.email");
				const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: callback } });
				if (!error) return { kind: "email_sent" };
				// The reason, never the address.
				console.error(`Sending an email link failed: ${error.code}`);
				if (error.code === "email_address_invalid") throw new DomainError("error.email");
				throw new DomainError(TOO_FAST.has(error.code ?? "") ? "error.too_fast" : "error.sign_in");
			}
			const { data, error } = await client.auth.signInWithOAuth({
				provider: method, options: {
					scopes:method==="linkedin_oidc" ? "openid profile email" : undefined,
					redirectTo: callback, skipBrowserRedirect: true,
					queryParams: method === "google" ? { prompt: "select_account" } : undefined,
				},
			});
			if (error || !data.url) throw new DomainError("error.sign_in");
			return { kind: "redirect", url: data.url };
		},

		async finishSignIn(url) {
			const code = url.searchParams.get("code");
			if (url.searchParams.get("error") === "access_denied") return "sign_in_cancelled";
			if (!code || url.searchParams.has("error")) return "sign_in_failed";
			const flowId = url.searchParams.get("sb_flow_id");
			const { data, error } = await client.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
			if (error) {
				console.error(`Ending a sign-in failed: ${error.code}`);
				return ["bad_code_verifier", "flow_state_expired", "flow_state_not_found", "pkce_code_verifier_not_found"]
					.includes(error.code ?? "") ? "sign_in_expired" : "sign_in_failed";
			}
			try {
				await rememberRepositories(client, data.user, data.session.provider_token);
			} catch {
				console.error("Could not refresh the list of public repositories.");
			}
			return "signed_in";
		},

		async signOut() {
			// Only this browser: other devices stay signed in.
			const { error } = await client.auth.signOut({ scope: "local" });
			if (error) throw new DomainError("error.sign_out");
		},
	};
}
