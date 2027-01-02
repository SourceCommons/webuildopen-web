import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("choose topics from the short list, find them again in a draft and edit them later", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/fr/ajouter?kind=project");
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
	await page.goto("/fr/florilege/modifier");
	await topic("généalogie").uncheck();
	await topic("cartes").check();
	await page.locator("form:has(.topic-picks) button.primary").click();
	await expect(page.locator(".facts")).toContainText("cartes");
	await expect(page.locator(".facts")).not.toContainText("généalogie");
	await page.goto("/fr/recherche?q=urbanisme");
	await expect(page.locator("main")).toContainText("Florilège");
	await page.locator('main a[href="/fr/tags/cities"]').first().click();
	await page.locator(".language-choice summary").click();
	await page.getByRole("contentinfo").getByRole("link", { name: "English", exact: true }).click();
	await expect(page).toHaveURL(/en\/tags\/cities$/);
	await expect(page.locator("h1")).toHaveText("cities");
	await expect(page.locator("main")).toContainText("Florilège");
});

test("a resource can answer a request in one confirmation", async ({ page }) => {
	await signIn(page, "en", "Ruth", "/en/join-between-relief-tiles");
	await page.locator("#solve summary").click();
	await page.locator("#solve input[type=search]").fill("Tree reader");
	await page.locator("#solve [role=option]").first().click();
	await page.getByRole("button", { name: "Suggest this solution" }).click();
	await expect(page.locator(".solutions")).toContainText(/Tree reader/i);
});
