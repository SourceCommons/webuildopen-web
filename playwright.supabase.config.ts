import { defineConfig, devices } from "@playwright/test";

const site = 5198;
const supabase = 54_321;

/** The real adapters, against a stand-in for Supabase running on this computer. */
export default defineConfig({
	testDir: "tests/supabase",
	reporter: "list",
	workers: 1,
	timeout: 20_000,
	use: {
		actionTimeout: 5000,
		baseURL: `http://localhost:${site}`,
		launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
	},
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
	webServer: [
		{
			command: "node tests/supabase/local-supabase.ts",
			url: `http://localhost:${supabase}/rest/v1/communities`,
			gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
			env: { FAKE_SUPABASE_PORT: String(supabase) },
		},
		{
			command: `npm run dev -- --port ${site} --strictPort`,
			url: `http://localhost:${site}/en`,
			env: {
				DEMO_MODE: "false", APP_URL: `http://localhost:${site}`, SUPABASE_URL: `http://localhost:${supabase}`,
				SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_stand_in",
				POSTHOG_TOKEN: "phc_local_only", POSTHOG_HOST: "https://posthog.invalid",
				TEXT_MODEL_URL: `http://localhost:${supabase}/text-model`,
				SESSION_SECRET: "only-for-this-local-test-0123456789",
			},
		},
	],
});
