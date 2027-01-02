import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signIn, visit } from "./helpers";

test("a request goes live, is closed, then opens again", async ({ page }) => {
	const history = "/dated-old-place-names/history";
	await signIn(page, "fr", "Émile", history);
	const steps = page.locator(".journey > li");
	const now = page.locator(".journey > [aria-current=step]");
	await expect(steps.locator("h2")).toHaveText(["Demande", "En service", "Clos"]);
	await expect(now.locator("h2")).toHaveText("Demande");
	await expect(page.locator(".journey > .next").last().locator(".endings li")).toHaveCount(3);
	await page.locator("summary", { hasText: "Mettre en service" }).click();
	await page.getByLabel("Adresse du résultat").fill("https://example.org/lieux");
	await page.getByRole("button", { name: "Mettre en service" }).click();
	await visit(page, "fr:/requests?state=live");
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
	await visit(page, "fr:/projects");
	await expect(page.getByRole("link", { name: "Anciens noms de lieux datés", exact: true })).toHaveCount(0);
	await visit(page, "fr:/requests?state=closed");
	await page.getByRole("link", { name: "Anciens noms de lieux datés", exact: true }).click();
	await expect(page.locator(".kind")).toHaveText("Projet · transféré");
	await page.locator(".tabs").getByText("Historique").click();
	await page.getByRole("button", { name: "Rouvrir" }).click();
	await expect(now.locator("h2")).toHaveText("En service");
});

test("a group build gathers requests, and each section has its goal, its tasks and its solutions", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/transcribed-old-registers");
	await page.getByRole("link", { name: "Ouvrir un chantier" }).click();
	await expect(page.getByLabel("Registres anciens transcrits")).toBeChecked();
	await page.fill("#title", "Lire tous les registres");
	await page.fill("#summary", "Un même outil pour lire les registres.");
	await page.fill("#goal", "Un registre se lit en entier.");
	await page.locator(".publish-row .primary").click();
	await expect(page.getByRole("status").first()).toContainText("Le chantier est ouvert.");
	await expect(page.locator(".goal").first()).toContainText("Un registre se lit en entier.");
	await expect(page.locator(".kind")).toHaveText("Chantier");
	const build = page.url();
	const sections = page.locator(".build-sections > li");
	await expect(sections).toHaveCount(1);

	await expect(sections.first().locator("h3")).toContainText("à commencer");

	// Tasks are added and ticked in place.
	const first = sections.first();
	await expect(first.locator(".tasks")).toBeHidden();
	await first.locator(".section-fold summary").filter({hasText:"Tâches"}).click();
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

	// A project is linked to the section.
	await first.locator(".section-fold summary").filter({hasText:"Solutions proposées"}).click();
	await expect(first.locator(".tasks")).toBeHidden();
	await first.getByText("Proposer une solution").click();
	await first.getByRole("combobox").fill("Lecteur d’actes");
	await first.getByRole("option").first().click();
	await sections.first().getByRole("button", { name: "Proposer cette solution" }).click();
	await expect(first.locator(".solutions")).toContainText("Lecteur d’actes");
	await expect(page.locator(".item-text > .offered")).toHaveCount(0);
	await expect(page.locator(".item-text > .expert-section + .build")).toHaveCount(1);
	await expect(page.locator(".section-index a")).toHaveText(["Registres anciens transcrits"]);
	await page.locator(".section-index a").click();
	await expect(page).toHaveURL(/#section-/);
	await visit(page, "fr:/record-reader");
	await expect(page.locator(".facts")).toContainText("Lire tous les registres");

	// A new request comes back to the group build.
	await page.goto(build);
	await page.getByRole("link", { name: "Publier une demande" }).click();
	await page.fill("#title", "Liste des abréviations");
	await page.fill("#summary", "Pour comprendre les actes.");
	await page.locator(".publish-row .primary").click();
	await expect(sections).toHaveCount(2);
	expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);

	await first.getByRole("button", { name: "Marquer comme résolu" }).click();
	await expect(page.locator(".progress").first()).toContainText("2 sections, 1 résolue");
	// A request closed without a solution is not counted as solved.
	await visit(page, "fr:/liste-des-abreviations/history");
	await page.locator("summary", { hasText: "Clore" }).click();
	await page.getByLabel("non abouti", { exact: true }).check();
	await page.getByRole("button", { name: "Clore", exact: true }).click();
	await page.goto(build);
	await expect(page.locator(".progress").first()).toHaveText("2 sections, 1 résolue, 1 close");
	await visit(page, "fr:/group-builds");
	await expect(page.locator(".entries li", { has: page.getByRole("link", { name: "Lire tous les registres", exact: true }) }).locator(".progress"))
		.toHaveText("2 sections, 1 résolue, 1 close");
	await page.goto(build);
	await sections.last().getByRole("button", { name: "Rouvrir" }).click();
	await expect(page.locator(".progress").first()).toHaveText("2 sections, 1 résolue");
	await first.getByRole("button", { name: "Rouvrir" }).click();
	await sections.last().getByText("Modifier", { exact: true }).click();
	await sections.last().getByRole("button", { name: "Retirer du chantier" }).click();
	await expect(sections).toHaveCount(1);

	// The request can join again from its own page.
	await visit(page, "fr:/liste-des-abreviations");
	await page.getByText("Ajouter à un chantier").click();
	await page.locator(".request-support").getByRole("button", { name: "Ajouter", exact: true }).click();
	await expect(page.locator(".part-of")).toContainText("Lire tous les registres");

	await page.goto(build + "/history");
	await page.locator("summary", { hasText: "Clore" }).click();
	await page.getByLabel("résolu", { exact: true }).check();
	await page.getByRole("button", { name: "Clore", exact: true }).click();
	await expect(page.locator(".journey > [aria-current=step] h2")).toContainText("résolu");
	await visit(page, "fr:/group-builds?state=closed");
	await expect(page.getByRole("link", { name: "Lire tous les registres", exact: true })).toBeVisible();
});

test("only the people concerned see what they can do", async ({ page }) => {
	await visit(page, "en:/shared-map-of-parishes/history");
	await expect(page.locator(".journey > li")).toHaveCount(2);
	await expect(page.locator(".journey form")).toHaveCount(0);
	await signIn(page, "en", "Ruth", "/shared-map-of-parishes/history");
	await expect(page.locator(".journey form")).toHaveCount(0);
	const csrf = await page.locator("input[name=csrf]").first().inputValue();
	const post = (path: string, form: Record<string, string>) => page.request.post(path, {
		headers: { Origin: new URL(page.url()).origin }, form: { csrf, ...form },
	});
	const denied = await post("/shared-map-of-parishes/history", { intent: "close", outcome: "stopped" });
	expect(denied.status()).toBe(400);
	expect(await denied.text()).toContain("only the team of this page");
	await visit(page, "en:/shared-map-of-parishes");
	await expect(page.locator(".build-sections").getByText("Mark as solved")).toHaveCount(0);
	const refused: Record<string, string>[] = [
		{ intent: "finish", target: "relief-tile-join" },
		{ intent: "section", target: "relief-tile-join", lang: "en", summary: "Changed", goal: "", todo: "" },
		{ intent: "add_task", target: "relief-tile-join", label: "Changed" },
		{ intent: "add_section", request: "transcribed-registers" },
	];
	for (const form of refused) expect((await post("/shared-map-of-parishes", form)).status(), form.intent).toBe(400);
});

test("a task keeps its own discussion after completion", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/transcribed-old-registers");
	const tasks = page.locator(".tasks a");
	const first = tasks.first();
	const title = await first.innerText();
	const url = await first.getAttribute("href");
	expect(url).toMatch(/\?task=[a-f0-9-]{36}$/);
	await first.click();
	await expect(page.locator("h1")).toHaveText(title);
	await page.fill("#reply-text", "Discussion de cette tâche");
	await page.locator("#reply > button").first().click();
	await expect(page.locator(".threads")).toContainText("Discussion de cette tâche");
	await visit(page, "fr:/transcribed-old-registers");
	await expect(page.locator(".threads")).not.toContainText("Discussion de cette tâche");
	await page.locator(".tasks button").first().click();
	await expect(first).toHaveAttribute("href", url!);
	await tasks.nth(1).click();
	await expect(page.locator(".threads")).toHaveCount(0);
	await page.goto(url!);
	await expect(page.locator(".threads")).toContainText("Discussion de cette tâche");
});

test("communities are retired", async ({ request }) => {
	for (const path of ["/communities", "/cartes", "/maps.atom", "/cartes.md"]) {
		expect((await request.get(path)).status()).toBe(404);
	}
});

test("task addresses stay the same between languages and link back to both parents", async ({ page }) => {
	await visit(page, "en:/shared-map-of-parishes");
	for (const link of await page.locator(".build-sections h3 > a, .build-sections h3 .tag, .section-index a").all()) {
		await expect(link).toHaveCSS("color", "rgb(19, 62, 165)");
	}
	await visit(page, "en:/join-between-relief-tiles");
	const first = page.locator(".tasks:visible a").first();
	await expect(first).toHaveText("Choose the licence");
	const address = await first.getAttribute("href");
	await first.click();
	await expect(page.locator("h1")).toHaveText("Choose the licence");
	await expect(page.locator(".path a")).toHaveText(["Shared map of parishes", "Join between relief tiles"]);
	await visit(page, "fr:" + address);
	await expect(page.locator("h1")).toHaveText("Choisir la licence");
	await page.locator(".path a").last().click();
	await expect(first).toHaveAttribute("href", address!);
});
