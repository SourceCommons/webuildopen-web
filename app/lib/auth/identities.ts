import type { User } from "@supabase/supabase-js";

export const NETWORKS = ["github", "x", "google", "linkedin_oidc"] as const;
export type Network = (typeof NETWORKS)[number];
export type LinkedAccount = { provider: Network; handle: string | null };

/** Only classify the known Auth error. Never display the callback text itself. */
export function missingProviderEmail(url: URL) {
	return url.searchParams.has("error") && /error getting user email from external provider|email (?:not found|is required)/i
		.test(url.searchParams.get("error_description") ?? "");
}

/** Read the individual OAuth identities, never the last login's user metadata. */
export function linkedAccounts(user: Pick<User, "identities">): LinkedAccount[] {
	return NETWORKS.flatMap((provider) => {
		const identity = user.identities?.find((one) => one.provider === provider || (provider === "x" && one.provider === "twitter"));
		if (!identity) return [];
		const info = identity.identity_data;
		const name: unknown = info?.user_name ?? info?.preferred_username ?? info?.screen_name;
		const pattern = provider === "github" ? /^[a-zA-Z0-9-]{1,39}$/ : /^\w{1,15}$/;
		return [{ provider, handle: (provider==="github" || provider==="x") && typeof name === "string" && pattern.test(name) ? name : null }];
	});
}
