import { expect, test } from "@playwright/test";
import { signIn, visit } from "./helpers";

test("choose topics from the short list, find them again in a draft and edit them later", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/add?kind=project");
	await page.fill("#title", "Florilège");
	await page.fill("#summary", "Des arbres généalogiques à feuilleter.");
	const topic = (name: string) => page.getByRole("checkbox", { name, exact: true });
	for (const name of ["généalogie", "villes", "histoire"]) await topic(name).check();
	await topic("histoire").uncheck();
	await page.reload();
	await expect(topic("villes")).toBeChecked();
	await expect(topic("histoire")).not.toBeChecked();
	// Three at most.
	for (const name of ["histoire", "cartes"]) await topic(name).check();
	await page.locator(".publish-row .primary").click();
	await expect(page.locator("#tags-error")).toContainText("trois");
	for (const name of ["histoire", "cartes"]) await topic(name).uncheck();
	await page.locator(".publish-row .primary").click();
	await expect(page).toHaveURL(/florilege/);
	await expect(page.locator(".facts .label")).toHaveText(["généalogie", "villes"]);
	await visit(page, "fr:/florilege/edit");
	await topic("généalogie").uncheck();
	await topic("cartes").check();
	await page.locator("form:has(.topic-picks) button.primary").click();
	await expect(page.locator(".facts")).toContainText("cartes");
	await expect(page.locator(".facts")).not.toContainText("généalogie");
	await visit(page, "fr:/search?q=urbanisme");
	await expect(page.locator("main")).toContainText("Florilège");
	await page.locator('main a[href="/tags/cities"]').first().click();
	await page.locator(".language-choice summary").click();
	await page.getByRole("contentinfo").getByRole("button", { name: "English", exact: true }).click();
	await expect(page).toHaveURL(/\/tags\/cities$/);
	await expect(page.locator("h1")).toHaveText("cities");
	await expect(page.locator("main")).toContainText("Florilège");
});

test("a project can answer a request in one confirmation", async ({ page }) => {
	await signIn(page, "en", "Ruth", "/join-between-relief-tiles");
	await page.locator("#solve summary").click();
	await page.locator("#solve input[type=search]").fill("Tree reader");
	await page.locator("#solve [role=option]").first().click();
	await page.getByRole("button", { name: "Suggest this solution" }).click();
	await expect(page.locator(".solutions")).toContainText(/Tree reader/i);
});

test("rank existing tags, suggest similar ones, and share a new keyword between languages", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/add?kind=project");
	const first = page.locator(".topic-picks label").first();
	const field = page.locator("input[name=keyword]");
	await expect(first.locator("small")).toHaveText("1");
	await page.fill("#title", "Flottille");
	await page.fill("#summary", "Retrouver la généalogie de marins.");
	await expect(first).toContainText("généalogie");
	await field.fill("GENEALOGY");
	await field.press("Enter");
	await field.fill("genealogie");
	await field.press("Enter");
	await expect(page.locator(".topic-picks input:checked")).toHaveCount(1);
	await field.fill("navigation");
	await field.press("Enter");
	await page.reload();
	await expect(page.getByRole("checkbox", { name: "navigation", exact: true })).toBeChecked();
	await page.locator(".publish-row .primary").click();
	await expect(page.locator(".facts .label")).toContainText(["généalogie","navigation"]);
	await visit(page, "en:/flottille/edit");
	await field.fill("navigatioo");
	await expect(page.locator(".keyword output")).toContainText("navigation");
	await expect(page.locator('.topic-picks input[value="k:navigation"] + span small')).toHaveText("1");
	await page.locator(".keyword button").click();
	await page.locator("form:has(.topic-picks) button.primary").click();
	await page.locator('a[href="/tags/~navigatioo"]').first().click();
	await expect(page.locator("main")).toContainText("Flottille");
	await visit(page, "fr:/search?q=navigation");
	await expect(page.locator('main a[href="/tags/~navigation"]').first()).toHaveText("navigation");
});
