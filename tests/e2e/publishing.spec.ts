import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 740 } });

test("an unsuccessful search can be revised without scripts in either language", async ({ page }) => {
	for (const [path, label, term] of [
		["/fr/recherche", "Modifier la recherche", "registres"],
		["/en/search", "Edit your search", "tree"],
	] as const) {
		await page.goto(path + "?q=zzzzzz");
		await page.getByRole("link", { name: label }).click();
		const search = page.getByRole("searchbox");
		await expect(search).toBeFocused();
		await expect(search).toHaveValue("zzzzzz");
		await search.fill(term);
		await search.press("Enter");
		await expect(page).toHaveURL(path + "?q=" + term);
	}
});

test("optional request details work by keyboard and survive validation on a small screen", async ({ page }) => {
	await signIn(page, "en", "Ruth", "/en/add?kind=missing");
	await page.locator("#title").fill("Local wetland inventory");
	await page.locator("#summary").fill("Identify the main bird habitats.");
	const type = page.locator("#type");
	await expect(type).toHaveValue("");
	await expect(page.locator("#body")).toBeHidden();
	await type.selectOption({ label: "Data (list, table)" });
	await type.press("Tab");
	await expect(page.locator(".request-extra > summary")).toBeFocused();
	await page.keyboard.press("Enter");
	await page.locator("#body").fill("Include seasonal ponds.");
	await page.locator("#spaces").fill("Wetlands; Projects");
	await page.getByRole("button", { name: "Publish", exact: true }).click();
	await expect(page.locator("#spaces")).toBeFocused();
	await expect(page.locator("#spaces")).toHaveAccessibleDescription(/Projects.*cannot be used/);
	await expect(page.locator("#spaces")).toHaveValue("Wetlands, Projects");
	await expect(type).toHaveValue("data");
	await expect(page.locator("#body")).toBeVisible();
	await expect(page.locator("#body")).toHaveValue("Include seasonal ponds.");
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
