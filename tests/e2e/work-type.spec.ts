import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("switch a project to a resource and back without changing the page", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/ajouter?kind=project");
	await page.locator("#title").fill("Herbier");
	await page.locator("#summary").fill("Identifier les espèces avec @racines");
	await page.getByRole("button", { name: "Publier", exact: true }).click();
	await expect(page.locator("h1")).toContainText("Herbier");
	const edit = async (type: string) => {
		await page.goto("/fr/herbier/modifier");
		await page.getByLabel("Type de fiche").selectOption(type);
		await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
	};
	await edit("data");
	await expect(page.locator("#url-error")).toContainText("ajoutez une adresse");
	await page.locator("#url").fill("https://example.org/herbier");
	await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
	await expect(page.locator("h1 .tag")).toHaveText("données");
	await expect(page.getByRole("link", { name: "@Racines" })).toBeVisible();
	await edit("project");
	await expect(page.locator("h1 .tag")).toHaveText("projet");
	await expect(page.locator(".facts")).toContainText("example.org/herbier");
	await page.goto("/fr/herbier/historique");
	await expect(page.getByText(/a changé le type/)).toHaveCount(2);
});
