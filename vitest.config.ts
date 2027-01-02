import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: { tsconfigPaths: true },
	test: { hookTimeout: 60_000, testTimeout: 20_000, include: ["tests/unit/**/*.test.ts", "tests/database/**/*.test.ts"] },
});
