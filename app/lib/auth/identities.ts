import type { User } from "@supabase/supabase-js";

export const NETWORKS = ["github", "x"] as const;
export type Network = (typeof NETWORKS)[number];
export type LinkedAccount = { provider: Network; handle: string | null };

/** Read the individual OAuth identities, never the last login's user metadata. */
export function linkedAccounts(user: Pick<User, "identities">): LinkedAccount[] {
	return NETWORKS.flatMap((provider) => {
		const identity = user.identities?.find((one) => one.provider === provider || (provider === "x" && one.provider === "twitter"));
		if (!identity) return [];
		const info = identity.identity_data;
		const name: unknown = info?.user_name ?? info?.preferred_username ?? info?.screen_name;
		const pattern = provider === "github" ? /^[a-zA-Z0-9-]{1,39}$/ : /^\w{1,15}$/;
		return [{ provider, handle: typeof name === "string" && pattern.test(name) ? name : null }];
	});
}
