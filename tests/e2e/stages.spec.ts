import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("a request becomes a group build, goes live, is closed, then opens again", async ({ page }) => {
	const history = "/fr/anciens-noms-de-lieux-dates/historique";
	await signIn(page, "fr", "Émile", history);
	const steps = page.locator(".journey > li");
	const now = page.locator(".journey > [aria-current=step]");
	await expect(steps.locator("h2")).toHaveText(["Demande", "Chantier", "En service", "Clos"]);
	await expect(now.locator("h2")).toHaveText("Demande");
	await expect(page.locator(".journey > .next").last().locator(".endings li")).toHaveCount(3);

	await page.locator("summary", { hasText: "Ouvrir un chantier" }).click();
	await page.getByLabel("Réussi quand").fill("On retrouve un lieu à toute date.");
	await page.getByRole("button", { name: "Ouvrir le chantier" }).click();
	await expect(page.getByRole("status")).toContainText("Le chantier est ouvert.");
	await expect(page.locator("h1")).toContainText("chantier");
	await expect(page.locator(".goal")).toContainText("On retrouve un lieu à toute date.");
	await page.goto("/fr/chantiers");
	await expect(page.getByRole("link", { name: "Anciens noms de lieux datés", exact: true })).toBeVisible();

	await page.goto(history);
	await expect(now.locator("h2")).toHaveText("Chantier");
	await page.locator("summary", { hasText: "Mettre en service" }).click();
	await page.getByLabel("Adresse du résultat").fill("https://example.org/lieux");
	await page.getByLabel("Type").selectOption("data");
	await page.getByRole("button", { name: "Mettre en service" }).click();
	await expect(page.locator("h1")).not.toContainText("chantier");
	await page.goto("/fr/chantiers?state=live");
	await expect(page.getByRole("link", { name: "Anciens noms de lieux datés", exact: true })).toBeVisible();

	await page.goto(history);
	await expect(now.locator("h2")).toHaveText("En service");
	await page.locator("summary", { hasText: "Clore cette page" }).click();
	await page.getByLabel("transféré", { exact: true }).check();
	await page.getByRole("button", { name: "Clore" }).click();
	await expect(page.locator("#moved-url-error, [role=alert]").first()).toBeVisible();
	await page.getByLabel("Adresse où le travail continue").fill("https://example.org/suite");
	await page.getByRole("button", { name: "Clore" }).click();
	await expect(now.locator("h2")).toContainText("transféré");
	await expect(now.getByRole("link", { name: /example.org\/suite/ })).toBeVisible();
	expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);

	// It leaves the lists and keeps its address.
	await page.goto("/fr/ressources");
	await expect(page.getByRole("link", { name: "Anciens noms de lieux datés", exact: true })).toHaveCount(0);
	await page.goto("/fr/chantiers?state=closed");
	await page.getByRole("link", { name: "Anciens noms de lieux datés", exact: true }).click();
	await expect(page.locator("h1")).toContainText("transféré");
	await page.locator(".tabs").getByText("Historique").click();
	await page.getByRole("button", { name: "Rouvrir" }).click();
	await expect(now.locator("h2")).toHaveText("En service");
});

test("only the people concerned see what they can do", async ({ page }) => {
	await page.goto("/en/shared-map-of-parishes/history");
	await expect(page.locator(".journey > li")).toHaveCount(4);
	await expect(page.locator(".journey form")).toHaveCount(0);
	await signIn(page, "en", "Ruth", "/en/shared-map-of-parishes/history");
	await expect(page.locator(".journey form")).toHaveCount(0);
	const csrf = await page.locator("input[name=csrf]").first().inputValue();
	const denied = await page.request.post("/en/shared-map-of-parishes/history", {
		headers: { Origin: new URL(page.url()).origin }, form: { csrf, intent: "close", outcome: "stopped" },
	});
	expect(denied.status()).toBe(400);
	expect(await denied.text()).toContain("only the team of this page");
});

test("a community has its drawing, and the people who run it change its sentence and take a page out", async ({ page }) => {
	await page.goto("/cartes?lang=fr");
	await expect(page.locator(".community-manager")).toHaveCount(0);
	const picture = page.locator(".backdrop img");
	expect(await picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
	const answer = await page.request.get(await picture.getAttribute("src") ?? "");
	expect(answer.headers()).toMatchObject({ "content-type": "image/svg+xml; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
	// It ends above the first section, from one edge of the window to the other.
	for (const width of [1440, 375]) {
		await page.setViewportSize({ width, height: 800 });
		const [drawing, first] = [await page.locator(".backdrop").boundingBox(), await page.locator("h2").first().boundingBox()];
		expect(drawing!.x).toBeLessThanOrEqual(0);
		expect(drawing!.width).toBeGreaterThanOrEqual(width);
		expect(drawing!.y + drawing!.height).toBeLessThan(first!.y);
	}

	await signIn(page, "fr", "Émile", "/fr/communautes");
	await expect(page).toHaveURL(/communautes$/);
	await page.goto("/cartes?lang=fr");
	await page.getByText("Gérer la communauté").click();
	expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
	await page.getByLabel("En français").fill("Les lieux d’hier et d’aujourd’hui.");
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expect(page.locator(".community-intro .lead")).toHaveText("Les lieux d’hier et d’aujourd’hui.");
	await page.getByText("Gérer la communauté").click();
	await page.getByLabel("Page", { exact: true }).selectOption({ label: "Petit Relief" });
	await page.getByRole("button", { name: "Retirer de la communauté" }).click();
	await expect(page.getByRole("status")).toContainText("La communauté est à jour.");
	await expect(page.getByRole("link", { name: "Petit Relief", exact: true })).toHaveCount(0);
	expect((await page.request.get("/fr/petit-relief")).status()).toBe(200);
});
