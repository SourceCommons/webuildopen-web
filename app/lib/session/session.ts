import { NETWORKS, type Network } from "../auth/identities";
import { z } from "zod";
import { DomainError } from "../domain/errors";
import { DEMO_LIMITS } from "../domain/limits";
import { needsSecureCookies, readCookie, writeCookie } from "./cookies";
import { type DemoState, demoStateSchema, emptyDemoState } from "./demo-state";
import { seal, unseal } from "./signed-cookie";

export const SESSION_COOKIE = "wbo_session";
const DRAFT_COOKIE = "wbo_draft";
const CONTRIBUTION_COOKIE = "wbo_contribution";
const DRAFT_SECONDS = 30 * 60;
const draftSchema = z.object({
	id: z.string(), expires: z.number(), values: z.record(z.string(), z.string()),
});

/** Confirmations shown once, on the page that follows a form. */
export const FLASHES = [
	"expert_pending", "expert_published", "expert_removed", "published", "solution_added", "joined", "existing", "replied", "reported", "linked", "needed", "confirmed", "built", "claimed",
	"build_opened", "section_added", "section_removed", "section_closed", "closed", "reopened", "space_changed", "backdrop_changed",
	"edited", "deleted", "space_deleted", "project_assigned", "account_deleted", "unlinked", "unsaid", "member", "left", "used", "withdrawn", "not_yours", "reset", "signed_in", "signed_out", "sign_in_failed", "email_sent",
	"prompt_published", "prompt_deleted", "rated", "unrated", "reviews_called", "waitlisted", "waitlist_left",
	"provider_email", "sign_in_expired", "sign_in_cancelled", "sign_out_failed", "account_linked", "link_failed", "link_cancelled",
] as const;
export type Flash = (typeof FLASHES)[number];

const sessionSchema = z.object({
	csrf: z.string().optional(),
	/** A confirmation that no longer exists is only left out. */
	flash: z.enum(FLASHES).optional().catch(undefined),
	finishedWriting: z.string().optional(),
	/** Where to go back once a sign-in started elsewhere is finished. */
	next: z.string().optional(),
	link: z.object({ userId: z.string(), provider: z.enum(NETWORKS), expires: z.number() }).optional(),
	demo: demoStateSchema.optional(),
});
type SessionData = z.infer<typeof sessionSchema>;

/** The signed cookie of one visitor, read once and written back if it changed. */
export class Session {
	#data: SessionData;
	#changed = false;
	#draft: z.infer<typeof draftSchema> | null = null;
	#draftCookie: string | null = null;
	#contribution: z.infer<typeof draftSchema> | null = null;
	contributionCookie: string | null = null;
	readonly #secret: string;
	readonly #secure: boolean;
	/** True when the request came with a valid session. */
	readonly existed: boolean;

	private constructor(data: SessionData | null, secret: string, secure: boolean) {
		this.#data = data ?? {};
		this.existed = data !== null;
		this.#secret = secret;
		this.#secure = secure;
	}

	static async open(request: Request, secret: string): Promise<Session> {
		const cookie = readCookie(request.headers.get("Cookie"), SESSION_COOKIE);
		const content = cookie ? sessionSchema.safeParse(await unseal(cookie, secret)) : null;
		const session = new Session(
			content?.success ? content.data : null,
			secret,
			needsSecureCookies(new URL(request.url)),
		);
		const draft = readCookie(request.headers.get("Cookie"), DRAFT_COOKIE);
		if (draft) {
			const parsed = draftSchema.safeParse(await unseal(draft, secret));
			if (parsed.success && parsed.data.expires > Date.now()) session.#draft = parsed.data;
			else session.clearDraft();
		}
		const contribution = readCookie(request.headers.get("Cookie"), CONTRIBUTION_COOKIE);
		if (contribution) {
			const parsed = draftSchema.safeParse(await unseal(contribution, secret));
			if (parsed.success && parsed.data.expires > Date.now()) session.#contribution = parsed.data;
			else session.clearContribution();
		}
		return session;
	}

	/** The token every form carries. Created the first time it is needed. */
	csrfToken(): string {
		if (!this.#data.csrf) {
			const bytes = crypto.getRandomValues(new Uint8Array(16));
			this.#data.csrf = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
			this.#changed = true;
		}
		return this.#data.csrf;
	}

	/** Whether this visitor has filled in a form: some of their pages then hold the token. */
	get hasToken(): boolean {
		return this.#data.csrf !== undefined;
	}

	matchesCsrfToken(value: unknown): boolean {
		const expected = this.#data.csrf;
		if (typeof value !== "string" || !expected || value.length !== expected.length) return false;
		let difference = 0;
		for (let i = 0; i < expected.length; i++) {
			difference |= expected.charCodeAt(i) ^ value.charCodeAt(i);
		}
		return difference === 0;
	}

	setFlash(flash: Flash): void {
		this.#data.flash = flash;
		this.#changed = true;
	}

	/** Clear only the matching local copy after discard or successful publication. */
	finishWriting(key: string) {
		this.#data.finishedWriting = key;
		this.#changed = true;
	}

	takeFinishedWriting() {
		const key = this.#data.finishedWriting;
		if (key) {
			delete this.#data.finishedWriting;
			this.#changed = true;
		}
		return key;
	}

	takeFlash(): Flash | null {
		const flash = this.#data.flash ?? null;
		if (flash) {
			delete this.#data.flash;
			this.#changed = true;
		}
		return flash;
	}

	setLink(path: string, userId: string, provider: Network): void {
		this.setNext(path);
		this.#data.link = { userId, provider, expires: Date.now() + 10 * 60_000 };
	}

	takeLink() {
		const link = this.#data.link;
		if (link) {
			delete this.#data.link;
			this.#changed = true;
		}
		return link;
	}

	setNext(path: string): void {
		delete this.#data.link;
		this.#data.next = path;
		this.#changed = true;
	}

	takeNext(): string | null {
		const next = this.#data.next ?? null;
		if (next) {
			delete this.#data.next;
			this.#changed = true;
		}
		return next;
	}

	/** A form opened by one account must not submit as the next account. */
	changeAccount(): void {
		delete this.#data.csrf;
		delete this.#data.link;
		delete this.#data.next;
		this.#changed = true;
	}

	/** A page and a contribution can both be in progress. No text in the redirect URL. */
	async saveDraft(values: Record<string, string>): Promise<string | null> {
		const id = crypto.randomUUID();
		const draft = { id, values, expires: Date.now() + DRAFT_SECONDS * 1000 };
		const sealed = await seal(draft, this.#secret);
		if (sealed.length > DEMO_LIMITS.cookieBytes) return null;
		const options = { secure: this.#secure, maxAge: DRAFT_SECONDS };
		if (["reply", "use", "rate"].includes(values.intent ?? "")) {
			this.#contribution = draft;
			this.contributionCookie = writeCookie(CONTRIBUTION_COOKIE, sealed, options);
		} else {
			this.#draft = draft;
			this.#draftCookie = writeCookie(DRAFT_COOKIE, sealed, options);
		}
		return id;
	}

	pageDraftId(kind: string) {
		return this.#draft?.values.kind === kind ? this.#draft.id : null;
	}

	draft(id: string | null) {
		return this.#draft?.id === id ? this.#draft.values : null;
	}

	contribution(item: string) {
		const saved = this.#contribution;
		return saved?.values.item === item ? { ...saved.values, draft: saved.id } as Record<string, string> : null;
	}

	hasContribution(id: string | null) {
		return this.#contribution?.id === id;
	}

	clearContribution() {
		this.#contribution = null;
		this.contributionCookie = writeCookie(CONTRIBUTION_COOKIE, "", { secure: this.#secure, maxAge: 0 });
	}

	get draftImageKey() {
		return this.#draft?.values.imageKey;
	}

	get hasPrivateDraft() {
		return Boolean(this.#draft || this.#contribution);
	}

	get draftCookie(): string | null {
		return this.#draftCookie;
	}

	clearDraft(): void {
		this.#draft = null;
		this.#draftCookie = writeCookie(DRAFT_COOKIE, "", { secure: this.#secure, maxAge: 0 });
	}

	get demo(): DemoState {
		return this.#data.demo ?? emptyDemoState();
	}

	/** Refuses a change that would not fit in one cookie, and keeps the old state. */
	async setDemo(demo: DemoState): Promise<void> {
		const next = { ...this.#data, demo };
		const size = (await seal(next, this.#secret)).length;
		if (size > DEMO_LIMITS.cookieBytes) throw new DomainError("error.demo.full");
		this.#data = next;
		this.#changed = true;
	}

	/** Forgets everything but the confirmation to show next. */
	clear(): void {
		this.clearDraft();
		this.clearContribution();
		this.#data = { finishedWriting: "*" };
		this.#changed = true;
	}

	/** The Set-Cookie header to send, or null when nothing changed. */
	async commit(): Promise<string | null> {
		if (!this.#changed) return null;
		if (Object.keys(this.#data).length === 0) {
			return writeCookie(SESSION_COOKIE, "", { secure: this.#secure, maxAge: 0 });
		}
		return writeCookie(SESSION_COOKIE, await seal(this.#data, this.#secret), { secure: this.#secure });
	}
}
