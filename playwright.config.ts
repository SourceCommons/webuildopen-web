import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PORT ?? 5199);

/** Runs against `npm run dev`, with no variable set: what a new computer gets. */
export default defineConfig({
	testDir: "tests/e2e",
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	reporter: "list",
	timeout: 60_000,
	use: {
		actionTimeout: 10_000,
		baseURL: `http://localhost:${port}`,
		trace: "retain-on-failure",
		// Set it when a browser is already installed somewhere on this machine.
		launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
	},
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
	webServer: {
		command: `npm run dev -- --port ${port} --strictPort`,
		url: `http://localhost:${port}/about`,
		reuseExistingServer: !process.env.CI,
	},
});
