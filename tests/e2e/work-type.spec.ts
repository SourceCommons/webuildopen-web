import { expect, test } from "@playwright/test";
import { signIn, visit } from "./helpers";

test("data published on its own is a project, which can offer something else later", async ({ page }) => {
	// A link written before the three kinds still prepares the right form.
	await signIn(page, "fr", "Ruth", "/add?kind=resource&type=data");
	await expect(page.getByLabel("Données", { exact: true })).toBeChecked();
	await page.locator("#title").fill("Herbier");
	await page.locator("#summary").fill("Identifier les espèces avec @racines");
	await page.locator("#url").fill("https://example.org/herbier");
	await page.getByRole("button", { name: "Publier", exact: true }).click();
	await expect(page.locator(".kind")).toHaveText("Projet");
	await expect(page.getByRole("row", { name: /Catégorie/ })).toContainText("Données");
});

test("code published on its own can later offer something else", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/tree-reader/edit");
	await expect(page.getByRole("checkbox", { name: "Code", exact: true })).toBeChecked();
	await page.getByRole("checkbox", { name: "API", exact: true }).check();
	await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
	await expect(page.getByRole("row", { name: /Catégorie/ }).locator(".category")).toHaveText(["Code", "API"]);
	await visit(page, "fr:/projects?type=api");
	await expect(page.getByRole("link", { name: "Lecteur d’arbres", exact: true })).toBeVisible();
});

test("a project found elsewhere is published without an owner", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/add?kind=project");
	const mine = page.getByLabel("Je m’occupe de ce projet");
	await expect(mine).toBeChecked();
	await mine.uncheck();
	await page.locator("#title").fill("Atlas des marées");
	await page.locator("#summary").fill("Les horaires des marées, port par port.");
	await page.getByRole("button", { name: "Publier", exact: true }).click();
	await expect(page.getByRole("row", { name: /Responsable/ })).toContainText("Personne pour l’instant");
});

test("the words of a request are saved without asking what the answer will be", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/transcribed-old-registers/edit");
	await page.locator("#summary").fill("Lire les registres de sa commune.");
	await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
	await expect(page.locator(".flash")).toContainText("Vos modifications sont enregistrées.");
	await expect(page.locator(".item-text .lead").first()).toContainText("Lire les registres de sa commune.");
});

test("combine categories and toggle contributions without losing sort order", async ({ page }) => {
	await visit(page, "fr:/projects?sort=views");
	const categories = page.locator("nav.categories");
	await categories.locator(".code").click();
	await categories.locator(".data").click();
	await expect(categories.locator("[aria-current]")).toHaveText(["Code", "Données"]);
	await expect(page.locator(".entries")).toContainText("Lecteur d’arbres");
	const toggle = page.locator(".contribution-filter a");
	await toggle.click();
	await expect(toggle).toHaveAttribute("aria-current", "true");
	await expect(categories.locator("[aria-current]")).toHaveCount(2);
	await categories.locator(".code").click();
	await expect(categories.locator("[aria-current]")).toHaveText("Données");
	await toggle.click();
	await expect(page).toHaveURL(/\/projects\?type=data&sort=views$/);
});
