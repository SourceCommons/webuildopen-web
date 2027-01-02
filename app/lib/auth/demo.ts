import { DEMO_ACCOUNTS, PROFILES } from "~/content/demo/data";
import type { DemoAccount } from "../session/demo-state";
import type { Session } from "../session/session";
import { type Auth, SIGN_IN_METHODS } from "./types";

function isDemoAccount(id: string): id is DemoAccount {
	return (DEMO_ACCOUNTS as readonly string[]).includes(id);
}

/** Signs in as Émile or Ruth. No account, no email, nothing leaves the site. */
export function createDemoAuth(session: Session): Auth {
	return {
		async currentUser() {
			const id = session.demo.user;
			const profile = PROFILES.find((one) => one.id === id);
			return id && profile ? { ...profile, superadmin: id === "emile", drawing: session.demo.drawings?.[id] ?? null } : null;
		},
		async methods() {
			return SIGN_IN_METHODS.filter(m=>m!=="linkedin_oidc");
		},
		async startSignIn() {
			// The address typed for an email link is ignored on purpose.
			return { kind: "choose", accounts: PROFILES.filter((profile) => isDemoAccount(profile.id)) };
		},
		async signOut() {
			const { user: _user, ...rest } = session.demo;
			await session.setDemo(rest);
		},
		async chooseAccount(accountId) {
			if (!isDemoAccount(accountId)) return false;
			await session.setDemo({ ...session.demo, user: accountId });
			return true;
		},
	};
}
