import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("the recipient edits a private draft before publishing it", async ({ page }) => {
	const inbox = "/fr/nouveautes/brouillons";
	expect((await page.goto(inbox))?.status()).toBe(404);
	await signIn(page, "fr", "Émile", "/fr/nouveautes");
	await page.getByRole("link", { name: "Brouillons des agents (1)" }).click();
	await page.getByRole("link", { name: "Pocket Atlas" }).click();
	const preview = page.url();
	const response = await page.reload();
	expect(response?.headers()["cache-control"]).toContain("no-store");
	await expect(page.locator(".draft-banner")).toContainText("Draft");
	await page.getByRole("link", { name: "Modifier", exact: true }).click();
	await page.getByRole("banner").getByRole("link", { name: "en", exact: true }).click();
	await page.locator("#title").fill("Atlas Trails");
	await page.locator("#body").fill("Maps for **walking**.");
	await page.getByRole("button", { name: "Save", exact: true }).click();
	await expect(page.locator(".item-text strong", { hasText: "walking" })).toBeVisible();
	expect((await page.request.get("/en/atlas-trails.md")).status()).toBe(404);
	expect(await (await page.request.get("/en/search.md?q=Atlas")).text()).not.toContain("Atlas Trails");
	await page.getByRole("button", { name: "Approve and publish" }).click();
	await expect(page).toHaveURL(/\/en\/atlas-trails/);
	await expect(page.locator(".draft-banner")).toHaveCount(0);
	expect(await (await page.request.get("/en/atlas-trails.md")).text()).toContain("Atlas Trails");
	expect((await page.goto(preview))?.status()).toBe(404);
});

test("another account cannot open the inbox", async ({ page }) => {
	await signIn(page, "en", "Ruth", "/en/news");
	await expect(page.getByRole("link", { name: /Agent drafts/ })).toHaveCount(0);
	expect((await page.goto("/en/news/drafts"))?.status()).toBe(404);
});
