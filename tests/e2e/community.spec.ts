import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("membership appears on the profile without a directory on the community page", async ({ page }) => {
	await page.goto("/fr");
	await page.goto("/genealogy");
	await page.getByRole("link", { name: "Rejoindre la communauté" }).click();
	await expect(page).toHaveURL(/\/fr\/connexion\?next=/);
	await signIn(page, "fr", "Ruth", "/fr/communautes/genealogy");
	await expect(page).toHaveURL(/\/genealogy$/);
	await page.getByRole("button", { name: "Rejoindre la communauté" }).click();
	await expect(page.getByRole("status").first()).toContainText("Vous faites partie de la communauté");
	await expect(page.getByRole("heading", { name: /Membres|Personnes/ })).toHaveCount(0);
	await expect(page.locator(".menu").getByRole("link", { name: "Personnes" })).toHaveCount(0);
	expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
	await page.goto("/fr/communautes");
	const community = page.locator(".communities-list > li").filter({ has: page.getByRole("link", { name: "genealogy", exact: true }) });
	await expect(community).toBeVisible();
	await expect(community).not.toContainText(/1 membre/);
	await page.goto("/fr/ruth");
	await expect(page.getByRole("table").getByRole("link", { name: "genealogy" })).toBeVisible();
	await page.goto("/genealogy");
	await page.getByRole("button", { name: "Quitter" }).click();
	await expect(page.getByRole("button", { name: "Rejoindre la communauté" })).toBeVisible();
});

test("saying one uses a resource, then reviewing it with a verified domain", async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 500 });
	await page.goto("/fr/lecteur-d-arbres");
	const reviews = page.getByRole("region", { name: "Avis" });
	// The button stands next to the one that opens the code. The form opens below both.
	const use = page.locator("#use");
	await expect(page.locator(".proof")).toHaveText("Utilisé par 2 projets");
	await use.getByText("J’utilise cette ressource").click();
	await use.getByLabel("Votre avis").fill("Mon premier avis");
	await use.getByRole("button", { name: "Publier" }).click();
	await expect(page).toHaveURL(/connexion\?next=/);
	await page.getByRole("button", { name: "Continuer avec Google" }).click();
	await page.getByRole("button", { name: "Continuer comme Ruth" }).click();
	await expect(use.getByLabel("Votre avis")).toHaveValue("Mon premier avis");
	// Back at the same place, not at the top of the page.
	await expect(use.locator("summary").first()).toBeInViewport();
	await expect(use.getByLabel("Votre avis")).toBeInViewport();
	await expect(reviews.getByRole("listitem")).toHaveCount(0);
	await use.getByLabel("Votre avis").fill("");
	await expect(use.getByRole("checkbox")).not.toBeChecked();
	await use.getByRole("button", { name: "Publier" }).click();
	await expect(page.locator(".proof")).toHaveText("Utilisé par 2 projets et 1 personne");
	await expect(page.getByText("J’utilise cette ressource")).toHaveCount(0);
	await expect(reviews).toContainText("Utilisé par Ruth");
	await expect(reviews).not.toContainText("(courriel vérifié");

	await reviews.getByRole("button", { name: "Montrer mon courriel vérifié @example.org" }).click();
	await expect(reviews).toContainText("(courriel vérifié @example.org)");
	await expect(page.locator(".proof")).toHaveText("Utilisé par 2 projets et 1 personne chez example.org");
	await reviews.getByRole("button", { name: "Masquer" }).click();
	await expect(reviews).not.toContainText("(courriel vérifié");
	await reviews.getByRole("button", { name: "Montrer mon courriel vérifié @example.org" }).click();

	await reviews.getByText("Ajouter un avis").click();
	await reviews.getByLabel("Votre avis").fill("Il lit nos arbres sans rien perdre.");
	await reviews.getByRole("button", { name: "Publier" }).click();
	await expect(reviews.getByRole("listitem")).toContainText("Il lit nos arbres sans rien perdre.");
	await expect(reviews.getByRole("listitem")).toContainText("courriel vérifié @example.org");
	await expect(page.getByRole("region", { name: "Discussion" })).not.toContainText("Il lit nos arbres");
	// Assistants and search engines read who says it, and from where.
	expect(await (await page.request.get("/fr/lecteur-d-arbres.md")).text())
		.toMatch(/## Avis\n\nRuth, courriel vérifié @example\.org, \d{4}-\d\d-\d\d\n\n> Il lit nos arbres sans rien perdre\./);
	expect(await page.locator('script[type="application/ld+json"]').last().textContent()).toContain('"reviewBody":"Il lit nos arbres sans rien perdre."');
	expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
	await page.setViewportSize({ width: 320, height: 640 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

	await page.goto("/fr/modifications");
	await expect(page.getByText("a donné son avis sur")).toBeVisible();
	await page.goto("/fr/lecteur-d-arbres");
	await reviews.getByText("supprimer", { exact: true }).click();
	await reviews.getByRole("button", { name: "Supprimer mon avis" }).click();
	await expect(reviews).toContainText("Aucun avis pour l’instant.");
});

test("the people who look after a page do not review it", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/fr/racines");
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
	await expect(page.getByRole("region", { name: "Avis" })).toHaveCount(0);
});

test("a creator confirms deletion and keeps their project in its other community", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/ajouter");
	await page.getByLabel("Nom").fill("Herbier de poche");
	await page.getByLabel("Description").fill("Reconnaître une plante en balade");
	await page.getByRole("checkbox", { name: "Cartes" }).check();
	await page.getByLabel("D’autres communautés").fill("Botanique");
	await page.getByRole("button", { name: "Publier" }).click();
	const facts = page.getByRole("table", { name: "En bref" });
	await facts.getByRole("link", { name: "Botanique" }).click();
	await page.getByText("Supprimer cette communauté", { exact: true }).click();
	await page.getByRole("button", { name: "Supprimer la communauté" }).click();
	await expect(page).toHaveURL("/botanique");
	await page.getByLabel("Oui, je veux supprimer cette communauté").check();
	await page.getByRole("button", { name: "Supprimer la communauté" }).click();
	await expect(page).toHaveURL("/fr/communautes");
	await expect(page.locator(".flash")).toContainText("La communauté a été supprimée.");
	expect((await page.request.get("/botanique")).status()).toBe(404);
	await page.goto("/fr/herbier-de-poche");
	await expect(facts.getByRole("link", { name: "Cartes" })).toBeVisible();
	await expect(facts.getByText("Botanique")).toHaveCount(0);
	await page.goto("/cartes");
	await expect(page.locator(".delete-page")).toHaveCount(0);
});

test("the superadmin deletes a shared community and assigns projects from the draft inbox", async ({ page }) => {
	await signIn(page, "en", "Émile", "/en/communities/genealogy");
	await page.getByText("Delete this community", { exact: true }).click();
	await page.getByLabel("Yes, I want to delete this community").check();
	await page.getByRole("button", { name: "Delete the community" }).click();
	await expect(page).toHaveURL("/en/communities");
	expect((await page.request.get("/genealogy")).status()).toBe(404);
	await page.goto("/fr/nouveautes/brouillons");
	const projects = page.getByRole("region", { name: "Projets sans communauté" });
	await expect(projects.getByRole("radio")).toHaveCount(2);
	await page.setViewportSize({ width: 360, height: 760 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
	expect((await new AxeBuilder({ page }).include("#projects").analyze()).violations.map(v => v.id)).toEqual([]);
	await projects.getByRole("radio", { name: "Vieux papiers" }).check();
	await projects.getByRole("button", { name: "Rattacher le projet" }).click();
	await expect(projects.locator(".error")).toContainText("choisissez une communauté");
	await expect(projects.getByRole("radio", { name: "Vieux papiers" })).toBeChecked();
	await projects.getByLabel("Cartes").check();
	await projects.getByLabel("D’autres communautés").fill("Archives");
	await projects.getByRole("button", { name: "Rattacher le projet" }).click();
	await expect(projects.getByRole("radio", { name: "Vieux papiers" })).toHaveCount(0);
	await expect(projects.getByRole("radio", { name: "Racines" })).toBeVisible();
	await expect(page.getByRole("link", { name: "Pocket Atlas" })).toBeVisible();
	await page.goto("/fr/vieux-papiers");
	const facts = page.getByRole("table", { name: "En bref" });
	await expect(facts.getByRole("link", { name: "Cartes" })).toBeVisible();
	await expect(facts.getByRole("link", { name: "Archives" })).toBeVisible();
});
