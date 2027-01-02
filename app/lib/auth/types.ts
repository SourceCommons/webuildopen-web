import type { LinkedAccount, Network } from "./identities";
import type { Profile } from "../domain/types";

export const SIGN_IN_METHODS = ["github", "google", "x", "linkedin_oidc", "email"] as const;
export type SignInMethod = (typeof SIGN_IN_METHODS)[number];

export type SignInStep =
	/** The demo: pick one of these people. */
	| { kind: "choose"; accounts: Profile[] }
	/** Continue on the identity provider's site. */
	| { kind: "redirect"; url: string }
	| { kind: "email_sent" };

export interface SignInRequest {
	method: SignInMethod;
	/** Only read for the "email" method. Never stored nor shown by the site. */
	email?: string;
}

export interface Auth {
	/** The person signed in, or null. Always verified, never just read. */
	currentUser(): Promise<Profile | null>;
	/** Only for the private account screen. Never part of a public Profile. */
	accountEmail?(): string | null;
	linkedAccounts?(userId: string): Promise<LinkedAccount[] | null>;
	startLink?(provider: Network, userId: string): Promise<string>;
	finishLink?(url: URL, provider: Network, userId: string): Promise<boolean>;
	/** The ways to sign in that work today, in the order shown. */
	methods(): Promise<SignInMethod[]>;
	startSignIn(request: SignInRequest): Promise<SignInStep>;
	signOut(): Promise<void>;
	/** Demo only. Undefined in real mode: the shortcut then does not exist. */
	chooseAccount?(accountId: string): Promise<boolean>;
	/** Real mode only: ends a sign-in started on another site. */
	finishSignIn?(url: URL): Promise<"signed_in" | "sign_in_failed" | "sign_in_expired" | "sign_in_cancelled">;
}
