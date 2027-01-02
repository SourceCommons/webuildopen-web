import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("suggest, remove, publish without a community and later edit the same bilingual tags", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/fr/ajouter?kind=project");
	await page.fill("#title", "Florilège");
	await page.fill("#summary", "La généalogie à Paris.");
	await expect(page.locator(".selected-tags button")).toHaveCount(2);
	const search = page.locator("#tag-search");
	await search.click();
	await page.getByRole("button", { name: "Retirer Paris" }).click();
	await page.fill("#summary", "La généalogie à Paris et ailleurs.");
	await search.fill("urbanisme");
	await search.press("Enter");
	await expect(page.locator(".selected-tags button")).toHaveCount(2);
	await page.reload();
	await expect(page.locator(".selected-tags")).toContainText("Urban planning");
	await expect(page.locator(".selected-tags")).not.toContainText("Paris");
	await page.locator(".publish-row .primary").click();
	await expect(page).toHaveURL(/florilege/);
	await page.goto("/fr/florilege/modifier");
	await page.getByRole("button", { name: "Retirer Genealogy" }).click();
	await search.fill("Paris");
	await page.locator("#tag-options [role=option]").first().click();
	await page.locator("form:has(#tag-search) button.primary").click();
	await expect(page.locator(".facts")).toContainText("Paris");
	await expect(page.locator(".facts")).not.toContainText("Genealogy");
	await page.goto("/fr/recherche?q=urbanisme");
	await expect(page.locator("main")).toContainText("Florilège");
	await page.locator('main a[href="/fr/tags/urban-planning-Q69883"]').first().click();
	await expect(page.locator("main a[href$='/Q69883']")).toHaveText(/Wikidata/);
	await page.locator(".language-choice summary").click();
	await page.getByRole("contentinfo").getByRole("link", { name: "English", exact: true }).click();
	await expect(page).toHaveURL(/en\/tags\/urban-planning-Q69883$/);
	await expect(page.locator("main")).toContainText("Florilège");
});

test("online suggestions outside the local set survive reloading a resource and respect the limit", async ({ page }) => {
	await page.route("**/actions/tags?*", route => route.fulfill({ json: [
		{ id: "Q142", name: "France", fr: "France", description: "country" },
	] }));
	await page.goto("/en/add?kind=resource");
	await page.fill("#title", "Paris Toronto Vancouver Sofia");
	await expect(page.locator(".selected-tags button")).toHaveCount(4);
	await page.fill("#tag-search", "france");
	await page.getByRole("option", { name: /France.*country/ }).click();
	await expect(page.locator("#tag-search")).toHaveAttribute("readonly", "");
	await page.reload();
	await page.getByRole("button", { name: "Remove France" }).click();
	await expect(page.locator("#tag-search")).toBeEditable();
});

test("a resource can answer a request after the reply is confirmed", async ({ page }) => {
	await signIn(page, "en", "Ruth", "/en/join-between-relief-tiles");
	await page.locator("#propose summary").click();
	await page.fill("#solution-search", "Tree reader");
	await page.locator("#propose [role=option]").first().click();
	await expect(page.locator('#reply [name="solution"]')).toBeChecked();
	await page.locator("#reply > button").first().click();
	await expect(page.locator(".facts tr", { hasText: "Suggestions" })).toContainText(/Tree reader/i);
});
