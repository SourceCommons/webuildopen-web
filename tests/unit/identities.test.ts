import type { SupabaseClient, UserIdentity } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { linkedAccounts, missingProviderEmail } from "~/lib/auth/identities";
import { createSupabaseAuth } from "~/lib/auth/supabase";
import { Session } from "~/lib/session/session";

const origin = "https://example.org";
const config = {
	mode: "supabase" as const, supabaseUrl: "https://auth.example.org", supabaseKey: "test",
	signInWithX: true, appUrl: origin, sessionSecret: "test-secret",
};
const identity = (provider: string, name: string) =>
	({ id: provider, identity_id: provider, user_id: "me", provider, identity_data: { user_name: name } }) satisfies UserIdentity;

describe("linked accounts", () => {
	it("distinguishes a missing provider email from cancellation or an invalid callback", () => {
		const callback = new URL(origin + "/auth/callback?error=server_error&error_description=Error+getting+user+email+from+external+provider");
		expect(missingProviderEmail(callback)).toBe(true);
		expect(missingProviderEmail(new URL(origin + "/auth/callback?error=access_denied"))).toBe(false);
		expect(missingProviderEmail(new URL(origin + "/auth/callback?code=other"))).toBe(false);
	});

	it("recognizes an existing Twitter identity as an X account", () => {
		expect(linkedAccounts({identities:[identity("twitter","maps")]})).toEqual([{provider:"x",handle:"maps"}]);
	});

	it("uses only the handle of that provider and never an email address", () => {
		expect(linkedAccounts({ identities: [
			identity("google", "private"), identity("linkedin_oidc","private"), identity("x", "handle_1"), identity("github", "private@example.org"),
		] })).toEqual([{ provider: "github", handle: null }, { provider: "x", handle: "handle_1" },
			{provider:"google",handle:null},{provider:"linkedin_oidc",handle:null}]);
	});

	it.each(["email", "github", "google", "x"])("can start from %s and refuses an existing identity", async (initial) => {
		const user = { id: "me", identities: [identity(initial, "existing")] };
		const linkIdentity = vi.fn<() => Promise<{ data: { url: string } }>>().mockResolvedValue({ data: { url: config.supabaseUrl } });
		const client = { auth: { getUser: async () => ({ data: { user } }), linkIdentity } } as unknown as SupabaseClient;
		const auth = createSupabaseAuth(client, config, origin, () => { throw new Error(); });
		const provider = initial === "github" ? "x" : "github";
		await expect(auth.startLink!(provider, "me")).resolves.toBe(config.supabaseUrl);
		expect(linkIdentity).toHaveBeenCalledWith({ provider, options: { redirectTo: origin + "/auth/callback", skipBrowserRedirect: true } });
		user.identities.push(identity(provider, "linked"));
		await expect(auth.startLink!(provider, "me")).rejects.toThrow("error.link_account");
		expect(linkIdentity).toHaveBeenCalledTimes(1);
	});

	it("accepts cookies only after confirming both the owner and the requested network", async () => {
		const user = { id: "another", identities: [identity("x", "linked")] };
		const accept = vi.fn<() => void>();
		const client = { auth: { exchangeCodeForSession: async () => ({ data: { user } }) } } as unknown as SupabaseClient;
		const auth = createSupabaseAuth(client, config, origin, () => ({ client, accept }));
		const callback = new URL(origin + "/auth/callback?code=test");
		expect(await auth.finishLink!(callback, "x", "me")).toBe(false);
		user.id = "me";
		expect(await auth.finishLink!(callback, "github", "me")).toBe(false);
		expect(accept).not.toHaveBeenCalled();
		expect(await auth.finishLink!(callback, "x", "me")).toBe(true);
		expect(accept).toHaveBeenCalledOnce();
	});

	it("invalidates a pending link on sign-out or account change", async () => {
		const session = await Session.open(new Request(origin), config.sessionSecret);
		session.setLink("/fr", "me", "x");
		session.changeAccount();
		expect(session.takeLink()).toBeUndefined();
		expect(session.takeNext()).toBeNull();
	});
});
