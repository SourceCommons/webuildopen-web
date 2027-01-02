import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("a request goes live, is closed, then opens again", async ({ page }) => {
	const history = "/fr/anciens-noms-de-lieux-dates/historique";
	await signIn(page, "fr", "Émile", history);
	const steps = page.locator(".journey > li");
	const now = page.locator(".journey > [aria-current=step]");
	await expect(steps.locator("h2")).toHaveText(["Demande", "En service", "Clos"]);
	await expect(now.locator("h2")).toHaveText("Demande");
	await expect(page.locator(".journey > .next").last().locator(".endings li")).toHaveCount(3);
	await page.locator("summary", { hasText: "Mettre en service" }).click();
	await page.getByLabel("Adresse du résultat").fill("https://example.org/lieux");
	await page.getByLabel("Type").selectOption("data");
	await page.getByRole("button", { name: "Mettre en service" }).click();
	await page.goto("/fr/demandes?state=live");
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
	await page.goto("/fr/demandes?state=closed");
	await page.getByRole("link", { name: "Anciens noms de lieux datés", exact: true }).click();
	await expect(page.locator("h1")).toContainText("transféré");
	await page.locator(".tabs").getByText("Historique").click();
	await page.getByRole("button", { name: "Rouvrir" }).click();
	await expect(now.locator("h2")).toHaveText("En service");
});

test("a group build gathers requests, and each section has its goal, its tasks and its solutions", async ({ page }) => {
	// It opens from a request, already ticked, in the same community.
	await signIn(page, "fr", "Ruth", "/fr/registres-anciens-transcrits");
	await page.getByRole("link", { name: "Ouvrir un chantier" }).click();
	await expect(page.getByLabel("Registres anciens transcrits")).toBeChecked();
	await page.fill("#title", "Lire tous les registres");
	await page.fill("#summary", "Un même outil pour lire les registres.");
	await page.fill("#goal", "Un registre se lit en entier.");
	await page.locator(".publish-row .primary").click();
	await expect(page.getByRole("status").first()).toContainText("Le chantier est ouvert.");
	await expect(page.locator(".goal").first()).toContainText("Un registre se lit en entier.");
	await expect(page.locator("h1 .build-label")).toHaveText("Chantier");
	await expect(page.locator("h1 .tag-build")).toHaveText("Ouvert");
	const build = page.url();
	const sections = page.locator(".build-sections > li");
	await expect(sections).toHaveCount(1);

	await expect(sections.first().locator("h3")).toContainText("à commencer");

	// Tasks are added and ticked in place.
	const first = sections.first();
	await first.getByText("Ajouter une tâche").click();
	await first.getByRole("textbox", { name: "Tâche" }).fill("Numériser les pages");
	await first.getByRole("button", { name: "Ajouter", exact: true }).click();
	await first.getByRole("checkbox", { name: "Numériser les pages" }).click();
	await expect(first.getByRole("checkbox", { name: "Numériser les pages" })).toHaveAttribute("aria-checked", "true");
	await expect(first.getByRole("checkbox", { name: "Choisir la licence" })).toHaveAttribute("aria-checked", "false");

	await expect(first.locator("h3")).toContainText("en cours");

	// The description and the goal change from the same place.
	await first.getByText("Modifier", { exact: true }).click();
	await first.getByLabel("Réussi quand").fill("Chaque page est relue deux fois.");
	await first.getByRole("button", { name: "Enregistrer" }).click();
	await expect(first.locator(".goal")).toContainText("Chaque page est relue deux fois.");

	// A resource is linked to the section.
	await first.getByText("Proposer une solution").click();
	await first.getByRole("combobox").fill("Lecteur d’actes");
	await first.getByRole("option").first().click();
	await sections.first().getByRole("button", { name: "Proposer cette solution" }).click();
	await expect(first.locator(".solutions")).toContainText("Lecteur d’actes");
	await page.goto("/fr/lecteur-d-actes");
	await expect(page.locator(".facts")).toContainText("Lire tous les registres");

	// A new request comes back to the group build.
	await page.goto(build);
	await page.getByRole("link", { name: "Publier une demande" }).click();
	await page.fill("#title", "Liste des abréviations");
	await page.fill("#summary", "Pour comprendre les actes.");
	await page.locator("#type").selectOption("data");
	await page.locator(".publish-row .primary").click();
	await expect(sections).toHaveCount(2);
	expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);

	await first.getByRole("button", { name: "Marquer comme résolu" }).click();
	await expect(page.locator(".progress").first()).toContainText("2 sections, 1 résolue");
	await first.getByRole("button", { name: "Rouvrir" }).click();
	await sections.last().getByText("Modifier", { exact: true }).click();
	await sections.last().getByRole("button", { name: "Retirer du chantier" }).click();
	await expect(sections).toHaveCount(1);

	// The request can join again from its own page.
	await page.goto("/fr/liste-des-abreviations");
	await page.getByText("Ajouter à un chantier").click();
	await page.locator(".request-support").getByRole("button", { name: "Ajouter", exact: true }).click();
	await expect(page.locator(".part-of")).toContainText("Lire tous les registres");

	await page.goto(build + "/historique");
	await page.locator("summary", { hasText: "Clore" }).click();
	await page.getByLabel("résolu", { exact: true }).check();
	await page.getByRole("button", { name: "Clore", exact: true }).click();
	await expect(page.locator(".journey > [aria-current=step] h2")).toContainText("résolu");
	await page.goto("/fr/chantiers?state=closed");
	await expect(page.getByRole("link", { name: "Lire tous les registres", exact: true })).toBeVisible();
});

test("only the people concerned see what they can do", async ({ page }) => {
	await page.goto("/en/shared-map-of-parishes/history");
	await expect(page.locator(".journey > li")).toHaveCount(2);
	await expect(page.locator(".journey form")).toHaveCount(0);
	await signIn(page, "en", "Ruth", "/en/shared-map-of-parishes/history");
	await expect(page.locator(".journey form")).toHaveCount(0);
	const csrf = await page.locator("input[name=csrf]").first().inputValue();
	const post = (path: string, form: Record<string, string>) => page.request.post(path, {
		headers: { Origin: new URL(page.url()).origin }, form: { csrf, ...form },
	});
	const denied = await post("/en/shared-map-of-parishes/history", { intent: "close", outcome: "stopped" });
	expect(denied.status()).toBe(400);
	expect(await denied.text()).toContain("only the team of this page");
	await page.goto("/en/shared-map-of-parishes");
	await expect(page.locator(".build-sections").getByText("Mark as solved")).toHaveCount(0);
	const refused: Record<string, string>[] = [
		{ intent: "finish", target: "relief-tile-join" },
		{ intent: "section", target: "relief-tile-join", lang: "en", summary: "Changed", goal: "", todo: "" },
		{ intent: "add_task", target: "relief-tile-join", label: "Changed" },
		{ intent: "add_section", request: "transcribed-registers" },
	];
	for (const form of refused) expect((await post("/en/shared-map-of-parishes", form)).status(), form.intent).toBe(400);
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
