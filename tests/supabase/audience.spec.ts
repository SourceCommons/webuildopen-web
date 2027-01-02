import { expect, test } from "@playwright/test";
import { visit } from "../e2e/helpers";

test("one opt-in page view, safe properties, persistent refusal and withdrawal", async ({ page }) => {
	const packets: { events: string[]; session: string }[] = [];
	await page.route("**/actions/audience", async route => {
		packets.push(route.request().postDataJSON());
		await route.fulfill({ status: 204 });
	});
	await page.setViewportSize({ width: 320, height: 640 });
	await visit(page, "fr:/search?q=secret@example.org#secret");
	await expect(page.locator("#audience")).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
	expect(packets).toEqual([]);
	await page.getByRole("button", { name: "Refuser" }).click();
	await page.reload();
	await expect(page.locator("#audience")).toBeHidden();
	expect(packets).toEqual([]);
	await page.getByRole("button", { name: "Mesure d’audience" }).click();
	await page.getByRole("button", { name: "Accepter" }).click();
	await expect.poll(() => packets.length).toBe(1);
	expect(packets[0]).toMatchObject({ events: ["$pageview", "search_results_viewed"], lang: "fr", results: "none" });
	await visit(page, "en:/add?title=secret");
	await expect.poll(() => packets.flatMap(p => p.events)).toContain("editor_opened");
	expect(new Set(packets.map(p => p.session)).size).toBe(1);
	expect(JSON.stringify(packets)).not.toContain("secret");
	await page.getByRole("button", { name: "Analytics" }).click();
	await page.getByRole("button", { name: "Decline" }).click();
	const before = packets.length;
	expect((await page.context().cookies()).some(cookie => cookie.name === "wbo_visit")).toBe(false);
	await visit(page, "en:/");
	expect(packets.length).toBe(before);
});

test("private messages, the account and notifications stay out of analytics", async ({ page }) => {
	const pages: string[] = [];
	await page.route("**/actions/audience", async route => {
		pages.push(route.request().postDataJSON().page);
		await route.fulfill({ status: 204 });
	});
	await visit(page, "en:/sign-in");
	await page.getByRole("button", { name: "Accept", exact: true }).click();
	await page.getByRole("button", { name: "Continue with GitHub" }).click();
	await page.getByRole("link", { name: "Ruth" }).click();
	await expect(page).toHaveURL("/");
	await expect.poll(() => pages).toContain("home");
	await visit(page, "fr:/news/messages");
	await expect(page.locator("[data-inbox]")).toBeVisible();
	const count = pages.length;
	await visit(page, "fr:/sign-in");
	await visit(page, "fr:/news");
	expect(pages).toHaveLength(count);
});
