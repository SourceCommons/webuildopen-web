import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { randomBytes } from "node:crypto";
import { bindings, defineConfig, exports as services } from "cf/config";
import { loadEnv } from "vite";

/**
 * Local development runs the demo with a throwaway session secret, so that
 * `npm run dev` needs no variable at all. A value present in `.env` wins: it is
 * then declared as a secret, which keeps it out of the generated files.
 */
function developmentEnv() {
	const local = loadEnv("development", process.cwd(), "");
	const withDefault = (name: string, fallback: string) =>
		local[name] === undefined ? bindings.text(fallback) : bindings.secret();
	return {
		// Left empty, this one is not "true": the demo is then off.
		DEMO_MODE: withDefault("DEMO_MODE", "true"),
		SESSION_SECRET: local.SESSION_SECRET ? bindings.secret() : bindings.text(randomBytes(32).toString("hex")),
		APP_URL: withDefault("APP_URL", ""),
		SUPABASE_URL: withDefault("SUPABASE_URL", ""),
		SUPABASE_PUBLISHABLE_KEY: withDefault("SUPABASE_PUBLISHABLE_KEY", ""),
		POSTHOG_HOST: withDefault("POSTHOG_HOST", ""),
		POSTHOG_TOKEN: withDefault("POSTHOG_TOKEN", ""),
		// Stands in for Workers AI, which only exists at Cloudflare.
		TEXT_MODEL_URL: withDefault("TEXT_MODEL_URL", ""),
	};
}

/** Values of a live site, outside Git. Without this file, what goes online is the demo. */
const live = existsSync("live.env") ? parseEnv(readFileSync("live.env", "utf8")) : {};
const domain = live.DOMAIN;

/** Only SESSION_SECRET is secret. It is handed to Cloudflare at each deployment. */
function liveEnv() {
	return {
		DEMO_MODE: bindings.text(domain ? "false" : "true"),
		APP_URL: bindings.text(domain ? `https://${domain}` : ""),
		SUPABASE_URL: bindings.text(live.SUPABASE_URL ?? ""),
		SUPABASE_PUBLISHABLE_KEY: bindings.text(live.SUPABASE_PUBLISHABLE_KEY ?? ""),
		POSTHOG_HOST: bindings.text(live.POSTHOG_HOST ?? ""),
		POSTHOG_TOKEN: bindings.text(live.POSTHOG_TOKEN ?? ""),
		SIGN_IN_WITH_X: bindings.text(live.SIGN_IN_WITH_X ?? "false"),
		SESSION_SECRET: bindings.secret(),
		// Translates what people write. Needs no key.
		AI: bindings.ai(),
		// Makes the photos that people send small, and forgets where they were taken.
		IMAGES: bindings.images(),
	};
}

export default defineConfig(({ mode }) => ({
	worker: {
		name: "webuildopen",
		compatibilityDate: "2026-12-17",
		entrypoint: "./workers/app.ts",
		exports: { MailSignal: services.durableObject({ storage: "sqlite" }) },
		domains: domain ? [domain, `www.${domain}`] : [],
		// Next to the database: a page asks it several questions in a row.
		placement: { region: "aws:ca-central-1" },
		// No second address for the same pages.
		workersDev: !domain,
		previewUrls: false,
		observability: { enabled: true },
		env: mode === "development" ? developmentEnv() : liveEnv(),
	},
}));
