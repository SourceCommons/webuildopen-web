import { parseHttpsUrl } from "./domain/urls";

export type Config = {
	sessionSecret: string;
	audience?: { token: string; host: string };
	/** Public address of the site, without a trailing slash. */
	appUrl: string | null;
} & ({ mode: "demo" } | { mode: "supabase"; supabaseUrl: string; supabaseKey: string; signInWithX: boolean });

/** The site refuses to answer until these problems are fixed. */
export class ConfigError extends Error {
	readonly problems: string[];

	constructor(problems: string[]) {
		super(`We Build Open cannot start:\n- ${problems.join("\n- ")}`);
		this.name = "ConfigError";
		this.problems = problems;
	}
}

const MIN_SECRET_LENGTH = 32;

function looksLikeSecretKey(key: string): boolean {
	if (key.startsWith("sb_secret_")) return true;
	const payload = key.split(".")[1];
	if (!payload) return false;
	try {
		return atob(payload.replaceAll("-", "+").replaceAll("_", "/")).includes("service_role");
	} catch {
		return false;
	}
}

/** Reads the variables. Problems name the variables, never their values. */
export function readConfig(env: object): Config {
	const values = env as Record<string, unknown>;
	const read = (name: string): string => {
		const value = values[name];
		return typeof value === "string" ? value.trim() : "";
	};
	const problems: string[] = [];

	const sessionSecret = read("SESSION_SECRET");
	if (sessionSecret.length < MIN_SECRET_LENGTH) {
		problems.push(`SESSION_SECRET must be set, with at least ${MIN_SECRET_LENGTH} characters.`);
	}
	const supabaseUrl = read("SUPABASE_URL");
	const supabaseKey = read("SUPABASE_PUBLISHABLE_KEY");
	const appUrl = read("APP_URL").replace(/\/+$/, "");
	const base = { sessionSecret, appUrl: appUrl || null };

	// Exactly "true": anything else, "TRUE" and "1" included, is real mode.
	if (values.DEMO_MODE === "true") {
		if (supabaseUrl || supabaseKey) {
			problems.push(
				"DEMO_MODE is true but SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY is set. " +
					"Remove them to run the demo, or set DEMO_MODE to false to use Supabase.",
			);
		}
		if (problems.length > 0) throw new ConfigError(problems);
		return { ...base, mode: "demo" };
	}

	if (!parseHttpsUrl(supabaseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(supabaseUrl)) {
		problems.push("SUPABASE_URL must be the https address of the project, since DEMO_MODE is not true.");
	}
	if (!supabaseKey) {
		problems.push("SUPABASE_PUBLISHABLE_KEY must be set, since DEMO_MODE is not true.");
	} else if (looksLikeSecretKey(supabaseKey)) {
		problems.push("SUPABASE_PUBLISHABLE_KEY holds a secret key. Use the publishable one, and replace the secret key.");
	}
	if (!appUrl) problems.push("APP_URL must be the public address of the site, since DEMO_MODE is not true.");
	if (problems.length > 0) throw new ConfigError(problems);
	return {
		...base, mode: "supabase", supabaseUrl: supabaseUrl.replace(/\/+$/, ""), supabaseKey,
		...(read("POSTHOG_TOKEN") && parseHttpsUrl(read("POSTHOG_HOST")) && {
			audience: { token: read("POSTHOG_TOKEN"), host: read("POSTHOG_HOST").replace(/\/+$/, "") },
		}),
		signInWithX: values.SIGN_IN_WITH_X === "true",
	};
}
