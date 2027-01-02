import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("two languages meet on the same missing piece", async ({ page }) => {
	// Ruth reads in English, finds the piece, and signs in to say she needs it.
	await page.goto("/en");
	await page.getByRole("link", { name: "Join between relief tiles" }).click();
	await expect(page.locator(".total")).toHaveText("1 project needs it");
	await page.getByRole("link", { name: "I need it too" }).click();
	await page.getByRole("button", { name: "Continue with GitHub" }).click();
	await page.getByRole("button", { name: "Continue as Ruth" }).click();

	// The choice opens by itself after the sign-in.
	await expect(page).toHaveURL(/\/en\/join-between-relief-tiles\?need=1/);
	await page.getByRole("button", { name: "Add my project" }).click();
	const facts = page.getByRole("table", { name: "At a glance" });
	await expect(facts.getByRole("link", { name: "Vieux papiers" })).toBeVisible();

	await page.getByLabel("Your message").fill("Old maps break in the same place. Can we share the test tiles?");
	await page.getByRole("button", { name: "Publish" }).click();
	await expect(page.getByText("Your message is published.")).toBeVisible();

	// The French page shows the same piece, and her message as she wrote it.
	await page.locator(".language-choice summary").click();
	await page.getByRole("contentinfo").getByRole("link", { name: "Français", exact: true }).click();
	await expect(page).toHaveURL(/\/fr\/raccord-entre-tuiles-de-relief$/);
	await expect(page.getByRole("table", { name: "En bref" }).getByRole("row", { name: /Nécessaire à/ })).toContainText(
		"Petit Relief et Vieux papiers",
	);
	const message = page.getByRole("listitem").filter({ hasText: "Can we share the test tiles?" });
	await expect(message).toContainText("Rédigé en anglais, en attente de traduction");
	await expect(message.locator("[lang=en]").first()).toContainText("Old maps break");
	await page.goto("/fr");
	await expect(page.getByRole("listitem").filter({ hasText: "Raccord entre tuiles de relief" })).toContainText(
		"2 projets en ont besoin",
	);
});

test("asking for something proposes the missing piece that already exists", async ({ page }) => {
	await page.goto("/fr");
	await page.getByRole("link", { name: "Ajouter un projet" }).click();
	await page.getByRole("link", { name: "Se connecter", exact: true }).click();
	await page.getByRole("button", { name: "Continuer avec Google" }).click();
	await page.getByRole("button", { name: "Continuer comme Émile" }).click();

	await page.getByLabel("Nom").fill("Cadastre parlant");
	await page.getByLabel("Description").fill("Retrouver la maison d’un aïeul");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page.getByText("La page est publiée.")).toBeVisible();
	await page.getByRole("link", { name: "Publier une demande pour ce projet" }).click();
	await expect(page.getByLabel("Pour quel projet")).toHaveValue("Cadastre parlant");
	await page.getByLabel("Que recherchez-vous").fill("d’anciens noms de lieux datés");
	await page.getByLabel("Pour quel usage").fill("placer chaque maison");
	await page.getByLabel("Type", { exact: true }).selectOption("data");
	await page.getByRole("button", { name: "Publier" }).click();

	await expect(page.getByRole("heading", { name: "Des pages semblables existent déjà" })).toBeVisible();
	// Choosing none of one's projects survives a return to the form.
	await page.getByRole("button", { name: "Revenir au formulaire" }).click();
	const project = page.getByLabel("Pour quel projet");
	await project.fill("");
	await page.getByRole("button", { name: "Publier" }).click();
	await page.getByRole("button", { name: "Revenir au formulaire" }).click();
	await expect(project).toHaveValue("");
	await project.fill("cadast");
	await page.getByRole("option", { name: "Cadastre parlant" }).click();
	await page.getByRole("button", { name: "Publier" }).click();
	await page.getByRole("radio", { name: /Oui, c’est Anciens noms de lieux datés/ }).check();
	await page.getByRole("button", { name: "Continuer" }).click();

	await expect(page).toHaveURL(/\/fr\/anciens-noms-de-lieux-dates$/);
	await expect(page.getByRole("table", { name: "En bref" }).getByRole("link", { name: "Cadastre parlant" })).toBeVisible();
	await page.goto("/fr/projets");
	await expect(page.getByRole("link", { name: "Cadastre parlant" })).toBeVisible();
	await page.goto("/fr/demandes");
	await expect(page.getByText("4 projets en ont besoin")).toBeVisible();
});

test.describe("without JavaScript", () => {
	test.use({ javaScriptEnabled: false });

	test("project suggestions also work without scripts", async ({ page }) => {
		await page.goto("/fr/registres-anciens-transcrits");
		await page.locator("#solve summary").click();
		await page.locator("#solve input[type=search]").fill("racines");
		await page.locator("#solve button").click();
		await page.locator(".project-results a").filter({ hasText: "Racines" }).click();
		await page.getByRole("link", { name: "Proposer cette solution" }).click();
		await page.getByRole("button", { name: "Continuer avec Google" }).click();
		await page.getByRole("button", { name: "Continuer comme Ruth" }).click();
		await page.getByRole("button", { name: "Proposer cette solution" }).click();
		await expect(page.locator(".solutions")).toContainText("Racines");
		await page.getByRole("button", { name: "Retirer la proposition Racines" }).click();
		await expect(page.locator(".solutions")).toHaveCount(0);
	});

	test("a page can be read, and a reply sent", async ({ page }) => {
		await page.goto("/fr/registres-anciens-transcrits");
		await expect(page.getByRole("heading", { level: 1 })).toContainText("Registres anciens transcrits");
		await expect(page.getByText("J’ai 80 pages déjà relues.")).toBeVisible();
		const original = page.locator(".original summary").first();
		await expect(original).toHaveText("Voir l’original", { useInnerText: true });
		await expect(original.locator("svg")).toBeVisible();
		await expect(page.getByText("I have 80 pages already checked.")).toBeHidden();
		await original.click();
		// The original takes the place of the translation, and back.
		await expect(page.getByText("I have 80 pages already checked.")).toBeVisible();
		await expect(page.getByText("J’ai 80 pages déjà relues.")).toBeHidden();
		await expect(original).toHaveText("Voir la traduction", { useInnerText: true });
		await original.click();
		await expect(page.getByText("J’ai 80 pages déjà relues.")).toBeVisible();

		await page.getByLabel("Votre message").fill("Un premier commentaire.");
		await page.locator("#reply > button").click();
		await expect(page).toHaveURL(/connexion\?next=/);
		expect(page.url()).not.toContain("commentaire");
		await page.getByRole("button", { name: "Continuer avec Google" }).click();
		await page.getByRole("button", { name: "Continuer comme Émile" }).click();
		await expect(page.getByLabel("Votre message")).toHaveValue("Un premier commentaire.");
		await expect(page.locator(".messages")).not.toContainText("Un premier commentaire.");
		await page.getByLabel("Votre message").fill("Je commence par la commune de Kerlann. Voir https://x.com/ruth/status/12 et https://huggingface.co/datasets/ruth/actes.");
		await page.getByRole("button", { name: "Publier" }).click();
		await expect(page.locator(".messages p").filter({ hasText: "Je commence par la commune de Kerlann." })).toBeVisible();
		await expect(page.getByRole("link", { name: "Post de @ruth sur X" })).toHaveAttribute("href", "https://x.com/ruth/status/12");
		await expect(page.getByRole("link", { name: "ruth/actes sur Hugging Face" })).toBeVisible();
		await expect(page.getByRole("link", { name: "Discussion (3)" })).toBeVisible();
		const own = page.locator(".messages li").last();
		await own.getByText("modifier", { exact: true }).click();
		await own.getByLabel("Modifier le message").fill("Je commence par Kerlann.");
		await own.getByRole("button", { name: "Enregistrer" }).click();
		await expect(own.locator("p").first()).toHaveText("Je commence par Kerlann.");
		await expect(own.locator("time")).toContainText("modifié");
	});

	test("a project, a link and a report go through", async ({ page }) => {
		await signIn(page, "en", "Ruth", "/en/add");
		await page.getByLabel("Name").fill("Pocket herbarium");
		await page.getByLabel("Description").fill("name a plant on a walk");
		await page.getByRole("button", { name: "Publish" }).click();
		await expect(page).toHaveURL(/\/en\/pocket-herbarium$/);

		await page.getByLabel(/Link another page/).fill("parish boundaries");
		await page.getByRole("button", { name: "Find" }).click();
		await page.getByRole("button", { name: "Add the link", exact: true }).click();
		await expect(page.getByRole("listitem").filter({ hasText: "Pocket herbarium uses Parish boundaries" })).toBeVisible();
		// A link added by mistake can be taken back.
		await page.getByText("Remove a link").click();
		await page.getByRole("button", { name: "Remove", exact: true }).click();
		await expect(page.getByText("The link is removed.")).toBeVisible();
		await expect(page.getByText("Pocket herbarium uses Parish boundaries")).toHaveCount(0);

		await page.goto("/en/transcribed-old-registers");
		await page.getByText("report", { exact: true }).last().click();
		await page.getByLabel("Reason for the report").last().fill("Test");
		await page.getByRole("button", { name: "Report the message" }).last().click();
		await expect(page.getByText("Message reported")).toBeVisible();
	});
});

test("a built piece turns blue everywhere, and each project confirms for itself", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/fr/registres-anciens-transcrits");
	await page.locator(".tabs").getByText("Historique").click();
	await page.locator("summary", { hasText: "Mettre en service" }).click();
	await page.getByLabel("Adresse du résultat").fill("https://example.org/registres");
	await page.getByLabel("Type").selectOption("data");
	await page.getByRole("button", { name: "Mettre en service" }).click();

	await expect(page).toHaveURL(/\/fr\/registres-anciens-transcrits$/);
	await expect(page.getByRole("heading", { level: 1 })).not.toContainText("demande");
	await page.getByRole("button", { name: "Oui, ce projet l’utilise" }).click();
	const facts = page.getByRole("table", { name: "En bref" });
	await expect(facts.getByRole("row", { name: /Utilisé par/ })).toContainText("Racines");
	await expect(facts.getByRole("row", { name: /Nécessaire à/ })).toContainText("Vieux papiers");
	await page.goto("/fr/racines");
	await expect(page.getByRole("link", { name: "Registres anciens transcrits" })).not.toHaveClass(/missing/);
});

test("a new name moves the address, and the former one redirects", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/fr/lecteur-d-arbres/modifier");
	await page.getByLabel("Nom").fill("Lecteur de familles");
	await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
	await expect(page).toHaveURL(/\/fr\/lecteur-de-familles$/);
	const former = await page.request.get("/fr/lecteur-d-arbres", { maxRedirects: 0 });
	expect(former.status()).toBe(301);
	expect(former.headers().location).toBe("/fr/lecteur-de-familles");
	await page.goto("/fr/lecteur-de-familles/historique");
	await page.getByText("Voir les modifications").click();
	await expect(page.getByRole("cell", { name: "Lecteur d’arbres" })).toBeVisible();
});

test("a project can only be edited by the people who look after it", async ({ page }) => {
	await page.goto("/fr/racines");
	await expect(page.getByRole("link", { name: "Modifier" })).toHaveCount(0);
	await signIn(page, "fr", "Ruth", "/fr/racines");
	await expect(page.getByRole("link", { name: "Modifier" })).toHaveCount(0);
	await page.goto("/fr/racines/modifier");
	await expect(page).toHaveURL(/\/fr\/racines#discussion$/);
	await expect(page.getByRole("status")).toContainText("proposer une modification dans la discussion");
	await page.goto("/fr/vieux-papiers");
	await expect(page.getByRole("link", { name: "Modifier" })).toBeVisible();
});

test("someone reads their news, then deletes a page of theirs", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr");
	await page.getByRole("link", { name: /^Nouveautés \(\d+\)$/ }).click();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nouveautés");
	await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: "Émile" }).first()).toBeVisible();
	await page.goto("/fr");
	await expect(page.getByRole("link", { name: "Nouveautés", exact: true })).toBeVisible();

	await page.goto("/fr/vieux-papiers/modifier");
	await page.locator(".manage-link a").click();
	await page.getByText("Supprimer cette page", { exact: true }).click();
	await page.getByLabel("Oui, je veux supprimer cette page").check();
	await page.getByRole("button", { name: "Supprimer la page" }).click();
	await expect(page.getByRole("status")).toContainText("La page est supprimée.");
	expect((await page.request.get("/fr/vieux-papiers")).status()).toBe(404);
	await page.goto("/fr/racines");
	await expect(page.getByRole("link", { name: "Vieux papiers" })).toHaveCount(0);
});

test("a repository fills in the fields, from the list or from its address", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/ajouter");
	const url = page.locator("#url");
	await expect(page.locator("input[inputmode=url]")).toHaveCount(1);
	await expect(url).toHaveValue("");
	await page.getByRole("button", { name: /exemple\/carnet-de-terrain/ }).click();
	await expect(url).toHaveValue("https://github.com/exemple/carnet-de-terrain");
	await expect(page.getByLabel("Nom")).toHaveValue("Carnet de terrain");
	await expect(page.locator("#license")).toHaveValue("MIT");
	await url.fill("");
	await url.click({ position: { x: 400, y: 18 } });
	await expect(url).toBeFocused();
	await expect(page.locator(".recent-repo")).toBeHidden();
	await url.fill("old-let");
	await expect(page.getByRole("option", { name: "exemple/old-letters" })).toBeVisible();
	await url.press("ArrowDown");
	await url.press("Enter");
	await expect(page.getByLabel("Nom")).toHaveValue("Old letters");
	await expect(page.getByLabel("Description")).toHaveValue("Read and sort the letters of your family");
	await expect(page.locator(".char-count")).toHaveText("Read and sort the letters of your family".length + "/320");
	// The language follows the final description, including any edits after import.
	await expect(page.locator("#lang")).toHaveValue("auto");
	await url.fill("github.com/quelqu-un/carnet-de-bord/blob/main/script.py");
	await expect(page.locator(".recent-repo")).toBeHidden();
	await expect(page.getByLabel("Nom")).toHaveValue("Carnet de bord");
	await expect(url).toHaveValue("github.com/quelqu-un/carnet-de-bord/blob/main/script.py");
	await expect(page.getByText(/Mode démo.*le formulaire est rempli avec un exemple/)).toBeVisible();
});

test("errors are written in full, and nothing typed is lost", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/ajouter?kind=resource");
	await expect(page.locator("#url")).toBeFocused();
	await expect(page.locator("#url")).toHaveAccessibleDescription(/GitHub.*Hugging Face/);
	await page.getByLabel("Nom").fill("Mon outil");
	await page.getByLabel("Description").fill("compter des moutons");
	// Nothing is chosen for the person.
	await expect(page.getByLabel("Type", { exact: true })).toHaveValue("");
	await page.getByLabel("Type", { exact: true }).selectOption("code");
	await page.getByLabel("Adresse", { exact: true }).fill("mon outil");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page.locator(".error")).toContainText("cette adresse n’est pas valide");
	await expect(page.getByLabel("Nom")).toHaveValue("Mon outil");
	// The page opens on what is left to correct, and completes a bare address by itself.
	await expect(page.getByLabel("Adresse", { exact: true })).toBeFocused();
	await page.getByLabel("Adresse", { exact: true }).fill("example.org/outil");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page.getByRole("link", { name: "Voir le code" })).toHaveAttribute("href", "https://example.org/outil");
});

test("the demo can be reset", async ({ page }) => {
	await signIn(page, "en", "Ruth", "/en/join-between-relief-tiles");
	await page.locator("#need summary").click();
	await page.getByRole("button", { name: "Add my project" }).click();
	await expect(page.getByText("2 projects need it")).toBeVisible();
	await page.getByRole("button", { name: "Reset the demo" }).click();
	await expect(page.getByText("The demo has been reset.")).toBeVisible();
	await expect(page.getByText("1 project needs it")).toBeVisible();
});

test("a person completes their profile from one screen", async ({ page }) => {
	await signIn(page, "en", "Ruth", "/en/ruth/edit");
	const options = page.locator(".animals img");
	const sources = () => options.evaluateAll((images) => images.map((image) => image.getAttribute("src")));
	await expect(options).toHaveCount(4);
	const first = await sources();
	await page.getByLabel("Name").fill("Ruth Archer");
	await page.getByRole("button", { name: "See more", exact: true }).click();
	await expect(options).toHaveCount(16);
	const expanded = await sources();
	expect(expanded.slice(0, 4)).toEqual(first);
	const chosen = expanded[4] ?? "";
	await page.getByRole("radio").nth(4).check();
	await page.getByRole("button", { name: "See other drawings" }).click();
	await expect(page.getByLabel("Name")).toHaveValue("Ruth Archer");
	await expect(page.getByRole("radio")).toHaveCount(16);
	expect(new Set([...expanded, ...await sources()]).size).toBe(32);
	await expect(page.locator(".kept img")).toHaveAttribute("src", chosen);
	await page.getByLabel("Website or personal page").fill("https://example.org/ruth");
	await page.getByLabel("Overview").press("Tab");
	await page.getByLabel("Description").press("Enter");
	await expect(page).toHaveURL(/\/en\/ruth-archer$/);
	await expect(page.locator("h1 img")).toHaveAttribute("src", chosen);
	await expect(page.getByRole("link", { name: "example.org/ruth" })).toBeVisible();
	const drawing = await page.request.get(chosen);
	expect(drawing.headers()["content-type"]).toBe("image/svg+xml");
	expect((await page.request.get("/drawings/BlueNothing.svg")).status()).toBe(404);
	await page.goto("/en/people");
	await expect(page.locator(`main img[src="${chosen}"]`)).toBeVisible();
	await page.goto("/en/ruth-archer/edit");
	await expect(page.locator(".animals input:checked + img")).toHaveAttribute("src", chosen);
});

test("a drawing taken by another account cannot be saved from a stale form", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/ruth/modifier");
	const url = page.url();
	const csrf = await page.locator(".pictures").locator("..").locator("input[name=csrf]").inputValue();
	const response = await page.request.post(url, {
		headers: { Origin: new URL(url).origin },
		form: { csrf, intent: "profile", name: "Ruth", picture: "21", summary: "À conserver." },
	});
	expect(response.status()).toBe(400);
	const pageText = await response.text();
	expect(pageText).toContain("ce dessin vient d’être pris");
	expect(pageText).toContain("À conserver.");
	expect(pageText).not.toContain('name="picture" value="21"');
});

test("the animal grid fits a phone and a new choice replaces the previous one", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 720 });
	await signIn(page, "fr", "Émile", "/fr/emile/modifier");
	await page.getByRole("button", { name: "Voir plus", exact: true }).click();
	await page.getByRole("button", { name: "Voir d’autres dessins" }).click();
	const grid = page.locator(".animals img");
	await expect(grid).toHaveCount(16);
	const cells = await grid.evaluateAll((images) => images.map((image) => image.getBoundingClientRect().toJSON()));
	expect(new Set(cells.map(({ x }) => x)).size).toBe(4);
	expect(new Set(cells.map(({ y }) => y)).size).toBe(4);
	expect(cells.every(({ width, height, right }) => width >= 44 && width === height && right <= 320)).toBe(true);
	await page.getByRole("radio", { name: /sur fond/ }).last().check();
	await expect(page.locator(".kept")).toBeHidden();
	const selected = await grid.last().getAttribute("src");
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expect(page.locator("h1 img")).toHaveAttribute("src", selected ?? "");
});

test("a word brings pages together, at a short address", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/ajouter");
	await page.getByLabel("Nom").fill("Herbier de poche");
	await page.getByLabel("Description").fill("Reconnaître une plante en balade");
	await page.getByRole("checkbox", { name: "Cartes" }).check();
	await page.getByLabel("D’autres communautés").fill("botanique, projets");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page.locator("#spaces")).toBeFocused();
	await expect(page.locator("#spaces")).toHaveAttribute("aria-invalid", "true");
	await expect(page.locator("#spaces")).toHaveAccessibleDescription(/projets.*ne peut pas servir/);
	await expect(page.locator(".error")).toContainText("projets");
	// A ticked community stays ticked after a refusal.
	await expect(page.getByRole("checkbox", { name: "Cartes" })).toBeChecked();
	await page.getByLabel("D’autres communautés").fill("botanique, maps");
	await page.getByRole("button", { name: "Publier" }).click();
	const facts = page.getByRole("table", { name: "En bref" });
	await expect(facts.getByRole("link", { name: "Cartes" })).toBeVisible();
	await facts.getByRole("link", { name: "botanique" }).click();
	await expect(page).toHaveURL("/botanique");
	await expect(page.getByRole("link", { name: "Herbier de poche" })).toBeVisible();

	await page.goto("/botanique");
	await expect(page).toHaveURL("/botanique");
	await page.getByRole("link", { name: "Ajouter un projet" }).click();
	await expect(page.getByRole("checkbox", { name: "botanique" })).toBeChecked();

	await page.goto("/fr/herbier-de-poche/modifier");
	await page.getByRole("checkbox", { name: "botanique" }).uncheck();
	await page.getByLabel("Description").fill("Reconnaître une plante au bord du chemin.");
	// One button saves the whole page.
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expect(page.getByText("Reconnaître une plante au bord du chemin.")).toBeVisible();
	await expect(facts.getByRole("link", { name: "botanique" })).toHaveCount(0);
	// The creator can still delete the empty community. Visitors no longer see it.
	await page.goto("/botanique");
	await expect(page.getByText("Supprimer cette communauté", { exact: true })).toBeVisible();
	await page.goto("/fr/connexion");
	await page.getByRole("button", { name: "Se déconnecter" }).click();
	expect((await page.request.get("/botanique")).status()).toBe(404);
	expect((await page.request.get("/nulle-part")).status()).toBe(404);
});

test("guests can prepare a project and publish only after review", async ({ page }) => {
	await page.goto("/fr/ajouter");
	await expect(page.locator("main")).not.toContainText(/sans compte|30 minutes/i);
	await page.getByLabel("Nom").fill("Atlas de poche");
	await page.getByLabel("Description").fill("Repérer les jardins de quartier");
	await page.getByLabel("D’autres communautés").fill("Jardins");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page.getByText("Brouillon enregistré dans ce navigateur pour 30 minutes.")).toBeVisible();
	await page.getByRole("button", { name: "Continuer avec Google" }).click();
	await page.getByRole("button", { name: "Continuer comme Ruth" }).click();
	await expect(page.getByLabel("Nom")).toHaveValue("Atlas de poche");
	await expect(page.getByLabel("D’autres communautés")).toHaveValue("Jardins");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page).toHaveURL(/\/fr\/atlas-de-poche$/);
	await expect(page.locator(".flash")).toContainText("La page est publiée");
	await expect(page.getByRole("link", { name: "LinkedIn" })).toBeVisible();
});

test("guest search preserves ordinary URLs and the language switch preserves the add form", async ({ page }) => {
	await page.goto("/fr/recherche?q=https%3A%2F%2Fexample.org%2Fannuaire");
	await page.getByRole("link", { name: "Ajouter cette adresse" }).click();
	await expect(page.locator("#url")).toHaveValue("https://example.org/annuaire");
	await page.locator(".language-choice summary").click();
	await page.getByRole("contentinfo").getByRole("link", { name: "English", exact: true }).click();
	await expect(page.locator("#url")).toHaveValue("https://example.org/annuaire");
});

test("switching from a profile does not land on the previous account's photo", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/ruth");
	await page.getByRole("link", { name: "Mon compte" }).click();
	await page.getByRole("button", { name: "Changer de compte" }).click();
	await page.getByRole("button", { name: "Continuer avec Google" }).click();
	await page.getByRole("button", { name: "Continuer comme Émile" }).click();
	await expect(page).toHaveURL(/\/fr$/);
	await expect(page.getByRole("status")).toContainText("Émile");
	await page.getByRole("link", { name: "Mon compte" }).click();
	await expect(page.getByRole("link", { name: "Voir mon profil public" })).toHaveAttribute("href", "/fr/emile");
});

test("a search engine finds a community in each language", async ({ page, baseURL }) => {
	await page.goto("/cartes?lang=fr");
	await expect(page.locator("html")).toHaveAttribute("lang", "fr");
	const link = (rel: string) => page.locator(`link[rel=${rel}`);
	await expect(link("canonical]")).toHaveAttribute("href", `${baseURL}/cartes?lang=fr`);
	await expect(link("alternate][hreflang=fr]")).toHaveAttribute("href", `${baseURL}/cartes?lang=fr`);
	for (const lang of ["en", "x-default"]) await expect(link(`alternate][hreflang=${lang}]`)).toHaveAttribute("href", `${baseURL}/cartes`);
	// People still share the short address, and the switch still changes the language.
	await expect(page.locator(".community-actions .share-options .to-copy")).toHaveText(`${baseURL}/cartes`);
	await page.locator(".language-choice summary").click();
	await page.getByRole("contentinfo").getByRole("link", { name: "English", exact: true }).click();
	await expect(page).toHaveURL("/cartes");
	await expect(page.locator("html")).toHaveAttribute("lang", "en");
	await expect(link("canonical]")).toHaveAttribute("href", `${baseURL}/cartes`);
	// Someone who read French elsewhere keeps the language of the result they opened, once they joined.
	await page.goto("/cartes?lang=fr");
	await page.goto("/cartes");
	await expect(page.locator("html")).toHaveAttribute("lang", "fr");
	// A language chosen on the way to sign-in wins over the one of the first address.
	await page.goto("/en/communities/cartes?lang=fr");
	await expect(page).toHaveURL("/cartes");
	await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("a community shares one root URL across languages and sign-in", async ({ page, baseURL }) => {
	await page.goto("/fr");
	await page.getByRole("link", { name: "Communautés", exact: true }).click();
	await expect(page).toHaveURL("/fr/communautes");
	const maps = page.getByRole("main").getByRole("link", { name: "Cartes" });
	await expect(maps).toHaveAttribute("href", "/cartes");
	await maps.click();
	await expect(page).toHaveURL("/cartes");
	await expect(page.locator("html")).toHaveAttribute("lang", "fr");
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", baseURL + "/cartes");
	await expect(page.locator(".brand")).toHaveText("we build open");
	await expect(page).toHaveTitle("Cartes : projets, demandes et ressources – we build open");
	await page.locator(".language-choice summary").click();
	await page.getByRole("contentinfo").getByRole("link", { name: "English", exact: true }).click();
	await expect(page.locator("html")).toHaveAttribute("lang", "en");
	await expect(page.locator("h1")).toHaveText("Maps");
	await expect(page.locator(".site-name")).toHaveAttribute("href", "/en");
	await expect(page).toHaveURL("/cartes");
	await page.getByRole("link", { name: "Sign in", exact: true }).click();
	await page.getByRole("button", { name: "Continue with GitHub" }).click();
	await page.getByRole("button", { name: /Ruth/ }).click();
	await expect(page).toHaveURL("/cartes");
	await expect(page.getByRole("link", { name: "My account" })).toBeVisible();
	await expect(page.getByRole("status")).toContainText("You are signed in.");
	await page.goto("/fr/espaces/cartes?ref=old");
	await expect(page).toHaveURL("/cartes?ref=old");
	await expect(page.locator("h1")).toHaveText("Cartes");
	expect((await page.request.get("/cartes", { maxRedirects: 0 })).status()).toBe(200);
});

test("the search on the front page leads to a community, or to what comes closest", async ({ page }) => {
	await page.goto("/fr");
	const search = page.getByRole("searchbox", { name: "Rechercher" });
	await search.fill("maps");
	await page.getByRole("button", { name: "Rechercher" }).click();
	await expect(page).toHaveURL("/cartes");
	await expect(page.locator("h1")).toHaveText("Cartes");
	await page.goto("/fr");
	await search.fill("des cartes");
	await page.getByRole("button", { name: "Rechercher" }).click();
	await expect(page).toHaveURL("/cartes");
	await page.goto("/fr");
	// Only French has this article: "des" belongs to the name elsewhere.
	await page.goto("/en/search?from=home&q=des+moines");
	await expect(page.locator("h1")).toContainText("des moines");
	await page.goto("/fr");
	await search.fill("ancien");
	await search.press("Enter");
	await expect(page.getByRole("link", { name: "Registres anciens transcrits" })).toBeVisible();
	// The search bar of every other page shows the community first, and stays on the results.
	await page.goto("/fr/recherche?q=cartes");
	await expect(page.getByRole("main").getByRole("link", { name: "Cartes", exact: true })).toHaveAttribute("href", "/cartes");
	// The singular finds it as well. Left empty, the home search opens the communities.
	await page.goto("/fr/recherche?q=carte");
	await expect(page.getByRole("main").getByRole("link", { name: "Cartes", exact: true })).toBeVisible();
	await page.goto("/fr");
	await page.getByRole("button", { name: "Rechercher" }).click();
	await expect(page).toHaveURL("/fr/communautes");
});

test("a community starts with its name", async ({ page }) => {
	await page.goto("/en/communities");
	await page.getByLabel("Name of the community").fill("beekeeping");
	await page.getByRole("button", { name: "Publish a first request" }).click();
	await expect(page.locator("input[name=kind]").last()).toHaveValue("missing");
	await expect(page.getByLabel("Other communities")).toHaveValue("beekeeping");
});

test("saving one thing never brings back an older text", async ({ page, context }) => {
	await signIn(page, "fr", "Ruth", "/fr/vieux-papiers/modifier");
	const other = await context.newPage();
	await other.goto("/fr/vieux-papiers/modifier");
	await other.getByLabel("Nom").fill("Papiers de famille");
	await other.getByLabel("Description").fill("Lire les actes de sa famille.");
	await other.getByRole("button", { name: "Enregistrer" }).click();
	await expect(other.getByText("Vos modifications sont enregistrées.")).toBeVisible();

	// This page still shows the former name and description: only the licence was changed here.
	await page.getByLabel("Licence").fill("MIT");
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expect(page.getByText("open source (MIT)", { exact: true })).toBeVisible();

	await page.goto("/fr/papiers-de-famille/modifier");
	await expect(page.getByLabel("Description")).toHaveValue("Lire les actes de sa famille.");
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expect(page.getByRole("alert")).toContainText("aucune modification");
	await expect(page.getByRole("alert")).toBeFocused();
});

test("people show the three most viewed pages and link to the full list", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr");
	// Keep the redirects after publishing out of the counts.
	await page.setExtraHTTPHeaders({ "Sec-Purpose": "prefetch" });
	for (const name of ["Herbier", "Cadastre", "Boussole"]) {
		await page.goto("/fr/ajouter");
		await page.getByLabel("Nom").fill(name);
		await page.getByLabel("Description").fill("Une collection à partager");
		await page.getByRole("button", { name: "Publier" }).click();
		await expect(page.locator("h1")).toContainText(name);
	}
	await page.setExtraHTTPHeaders({});
	await page.request.get("/fr/boussole", { headers: {
		"Sec-Fetch-Dest": "document",
		"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
	} });
	await page.goto("/fr/personnes");
	const works = page.locator(".entries > li").filter({ hasText: "Ruth" }).locator("p.meta");
	await expect(works).toHaveText("maintient Boussole, Vieux papiers, Herbier et 1 autre");
	await works.getByRole("link", { name: "1 autre" }).click();
	await expect(page).toHaveURL("/fr/ruth#works");
	await expect(page.locator("#works + .entries .entry-name a")).toHaveText(["Boussole", "Vieux papiers", "Herbier", "Cadastre"]);
	await page.goto("/en/people");
	await expect(works.getByRole("link", { name: "1 more" })).toHaveAttribute("href", "/en/ruth#works");
});

test("a project says what it does best and where to contribute", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/fr/racines");
	await page.getByRole("link", { name: "Indiquer sa spécialité et où contribuer" }).click();
	await page.getByLabel("Spécialité").fill("Remplir un arbre à plusieurs");
	await page.getByLabel("Où contribuer").fill("Relire les dates\nTraduire l’aide");
	await page.getByRole("button", { name: "Enregistrer" }).click();

	await expect(page.getByRole("heading", { name: "Spécialité" })).toBeVisible();
	const contribute = page.locator("section").filter({ has: page.getByRole("heading", { name: "Contribuer" }) });
	await expect(contribute.getByRole("listitem")).toHaveText(["Relire les dates", "Traduire l’aide"]);
	// What the project already links to is not repeated among its neighbours.
	const nearby = page.locator("section").filter({ has: page.getByRole("heading", { name: "Dans la même communauté" }) });
	await expect(nearby.getByRole("link")).toHaveText(["Lecteur d’actes", "Vieux papiers"]);
	expect(await (await page.request.get("/fr/racines.md")).text()).toContain("## Où contribuer\n\n- Relire les dates");
	// Written in one language only: the other one shows it as written.
	await page.goto("/en/racines");
	await expect(page.locator("ul[lang=fr]").first()).toHaveText("Remplir un arbre à plusieurs");
	await page.goto("/fr/racines/historique");
	await page.getByText("Voir les modifications").first().click();
	await expect(page.getByRole("rowheader", { name: "Où contribuer" })).toBeVisible();
});

test("a project close to another one is invited to strengthen it", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/fr/ajouter");
	await page.getByLabel("Nom").fill("Vieux papiers v2");
	await page.getByLabel("Description").fill("Lire des actes anciens");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page.getByText("Un projet qui existe déjà gagne à recevoir votre aide.")).toBeVisible();
	await expect(page.getByRole("link", { name: "Vieux papiers", exact: true })).toBeVisible();
});

test("related pages can be added from the editor without losing Markdown", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/fr/racines/modifier");
	const body = "Racines avec **la famille**, [[Vieux papiers]] et [le guide](https://example.org/a).\n\n[Danger](javascript:alert(1)) <img src=x> ![pixel](https://example.org/x)\n\n    [[3,4]]\n\n# Chapitre\n\nDétails\n===\n\n1. Un\n2. Deux\n\n> # Note\n\n- ## Résumé\n\n[[# Test]]";
	await page.locator("#body").fill(body);
	await page.locator("#already").fill("## Sources\n\n*Archives* et `[[1,2]]`");
	await page.locator("#todo").fill("- [x] Lire\n- [ ] **Transcrire**");
	const search = page.locator("#link-query");
	await search.fill("vie");
	const option = page.locator("#related").getByRole("option", { name: /Vieux papiers/ });
	await expect(option).toContainText("projet");
	await search.press("Escape");
	await expect(option).toBeHidden();
	await search.fill("Vieux");
	await expect(option).toBeVisible();
	await search.press("ArrowDown");
	await search.press("Enter");
	await page.locator(".selected-page select").selectOption("out:uses");
	await page.getByRole("button", { name: "Ajouter le lien" }).click();
	await expect(page.locator(".linking [role=status]")).toContainText("Le lien est ajouté.");
	await expect(page.locator("#body")).toHaveValue(body);
	await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
	await expect(page.locator(".item-text > .lead")).toHaveText("Un arbre généalogique qu’une famille remplit à plusieurs.");
	const overview = page.locator(".item-text > .lead + p");
	await expect(overview.locator("strong")).toHaveText("la famille");
	await expect(overview.locator("a[href='/fr/vieux-papiers']")).toBeVisible();
	await expect(page.getByRole("link", { name: "le guide" })).toHaveAttribute("href", "https://example.org/a");
	await expect(page.locator(".item-text img[src=x], .item-text img[src*=example], a[href^='javascript:']")).toHaveCount(0);
	await expect(page.locator(".item-more em")).toHaveText("Archives");
	await expect(page.locator(".item-more code")).toHaveText("[[1,2]]");
	await expect(page.getByRole("heading", { name: /^(Sources|Chapitre|Détails)$/ })).toHaveCount(0);
	const size = await page.locator("body").evaluate(el => getComputedStyle(el).fontSize);
	for (const name of ["Sources", "Chapitre", "Détails"]) {
		await expect(page.getByText(name, { exact: true }).and(page.locator("p > strong"))).toHaveCSS("font-size", size);
	}
	await expect(page.locator(".item-text ol li")).toHaveText(["Un", "Deux"]);
	await expect(page.locator(".task")).toHaveText(["☑ Lire", "☐ Transcrire"]);
	await expect(page.locator(".relations").getByRole("link", { name: "Vieux papiers" })).toBeVisible();
	const raw = await (await page.request.get("/fr/racines.md")).text();
	expect(raw).not.toMatch(/^#{1,6} (Chapitre|Sources)$|^===/m);
	expect(raw).toContain("> \\# Note");
	expect(raw).toContain("- \\## Résumé");
	expect(raw).toContain("\\# Test");
	expect(raw).toContain("    [[3,4]]");
	expect(raw).toContain("*Archives* et `[[1,2]]`");
	expect(raw).toContain("## Où contribuer\n\n- [x] Lire\n- [ ] **Transcrire**");
	await page.locator("#link-query").fill("Petit Rel");
	await page.locator("#related").getByRole("option", { name: /Petit Relief/ }).click();
	await expect(page.locator(".selected-page select")).toBeVisible();
});

test("character counts follow both languages, prefill, user input and edit", async ({ page }) => {
	for (const path of ["/fr/ajouter?kind=missing", "/en/add?kind=project", "/fr/ajouter?kind=resource"]) {
		await page.goto(path + "&summary=Bonjour");
		await expect(page.locator("#summary-count")).toHaveText("7/320");
		await page.locator("#summary").fill("é".repeat(120));
		await expect(page.locator("#summary-count")).toHaveText("120/320");
		await page.locator("#summary").fill("");
		await expect(page.locator("#summary-count")).toHaveText("0/320");
	}
	await signIn(page, "fr", "Émile", "/fr/racines/modifier");
	const size = (await page.locator("#summary").inputValue()).length;
	await expect(page.locator("#summary-count")).toHaveText(size + "/320");
});

test("a guest reply can be discarded and is never shown on another item", async ({ page }) => {
	await page.goto("/fr/racines");
	await page.locator("#reply-text").fill("Brouillon privé");
	await page.locator("#reply > button").click();
	await page.getByRole("link", { name: "Revenir au brouillon" }).click();
	await expect(page.locator("#reply-text")).toHaveValue("Brouillon privé");
	await page.goto("/fr/vieux-papiers");
	await expect(page.locator("#reply-text")).toHaveValue("");
	await page.goto("/fr/racines");
	await page.getByRole("button", { name: "Effacer ce brouillon" }).click();
	await expect(page.locator("#reply-text")).toHaveValue("");
});

test("an expired reply can be resubmitted without losing the text", async ({ page }) => {
	await page.goto("/fr/racines");
	await page.locator("#reply-text").fill("Comment proposer une traduction ?");
	await page.locator("#reply > button").click();
	await page.getByRole("button", { name: "Continuer avec Google" }).click();
	await page.getByRole("button", { name: "Continuer comme Émile" }).click();
	await expect(page.locator("#reply input[name=draft]")).toHaveCount(1);
	await page.context().clearCookies({ name: "wbo_contribution" });
	await page.locator("#reply > button").first().click();
	await expect(page.locator("#reply .error")).toContainText("expiré");
	await expect(page.locator("#reply input[name=draft]")).toHaveCount(0);
	await expect(page.locator("#reply-text")).toHaveValue("Comment proposer une traduction ?");
	await page.locator("#reply > button").click();
	await expect(page.locator(".messages")).toContainText("Comment proposer une traduction ?");
});

test("confirming a reply twice in quick succession sends only one request", async ({ page }) => {
	await page.goto("/fr/racines");
	await page.locator("#reply-text").fill("Voici ma proposition.");
	await page.locator("#reply > button").click();
	await page.getByRole("button", { name: "Continuer avec Google" }).click();
	await page.getByRole("button", { name: "Continuer comme Ruth" }).click();
	await expect(page.locator("#reply input[name=draft]")).toHaveCount(1);
	let posts = 0;
	page.on("request", request => { if (request.method() === "POST" && request.url().includes("/fr/racines")) posts++; });
	await page.locator("#reply").evaluate((form: HTMLFormElement) => {
		form.requestSubmit();
		form.requestSubmit();
	});
	await expect(page.locator(".messages")).toContainText("Voici ma proposition.");
	expect(posts).toBe(1);
});

test("first keystroke survives navigation and the community choices follow the language", async ({ page }) => {
	await page.goto("/fr/ajouter");
	await page.locator("#title").pressSequentially("A");
	await page.goto("/fr");
	await page.goto("/fr/ajouter");
	await expect(page.locator("#title")).toHaveValue("A");
	await page.locator("#summary").fill("À suivre");
	await page.getByLabel("Cartes", { exact: true }).check();
	await page.getByLabel("D’autres communautés").fill("Oiseaux");
	await page.locator(".language-choice summary").click();
	await page.getByRole("contentinfo").getByRole("link", { name: "English", exact: true }).click();
	await expect(page.locator("#summary-count")).toHaveText("8/320");
	await expect(page.getByLabel("Maps", { exact: true })).toBeChecked();
	await expect(page.locator("#spaces")).toHaveValue("Oiseaux");
	await page.goto("/fr/ajouter?kind=missing");
	await expect(page.locator("#title")).toHaveValue("");
	await page.locator("#title").fill("Des cartes");
	await page.goto("/fr/ajouter?kind=project&title=Recherche");
	await expect(page.locator("#title")).toHaveValue("Recherche");
	await page.goto("/fr/ajouter?kind=project");
	await page.getByRole("button", { name: "Effacer ce brouillon" }).click();
	await expect(page.locator("#title")).toHaveValue("");
	await page.goto("/en/add?kind=missing");
	await expect(page.locator("#title")).toHaveValue("Des cartes");
	await page.evaluate(() => {
		const key = "wbo-write:missing";
		localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires: Date.now() - 1 }));
	});
	await page.reload();
	await expect(page.locator("#title")).toHaveValue("");
});

test("replies and reviews resume independently on the right page and language", async ({ page }) => {
	await page.goto("/fr/lecteur-d-arbres");
	await page.locator("#reply-text").fill("Je propose une carte.");
	await page.getByText("J’utilise cette ressource").click();
	await page.locator("#review-text").fill("Très utile !");
	await page.goto("/fr/racines");
	await expect(page.locator("#reply-text")).toHaveValue("");
	await page.goto("/en/tree-reader");
	await expect(page.locator("#review-text")).toBeVisible();
	await expect(page.locator("#review-text")).toHaveValue("Très utile !");
	await expect(page.locator("#reply-text")).toHaveValue("Je propose une carte.");
	await page.locator("#reply [data-erase]").click();
	await page.reload();
	await expect(page.locator("#reply-text")).toHaveValue("");
	await expect(page.locator("#review-text")).toHaveValue("Très utile !");
	await page.locator("[data-write=use] > button").first().click();
	await expect(page).toHaveURL(/sign-in\?next=/);
	await page.getByRole("button", { name: "Continue with Google" }).click();
	await page.getByRole("button", { name: "Continue as Ruth" }).click();
	await expect(page.locator("#review-text")).toHaveValue("Très utile !");
	await page.locator("[data-write=use] > button").first().click();
	await expect(page.locator(".reviews .messages")).toContainText("Très utile !");
	expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("wbo-write:")))).toEqual([]);
});

test("a reaction returns focused for confirmation, with the unsubmitted text intact", async ({ page }) => {
	await page.goto("/fr/racines");
	await page.locator("#reply-text").fill("On peut travailler ensemble.");
	const row = page.locator(".full .feedback");
	await row.locator(".reactions").hover();
	await row.locator("[data-choice=love]").click();
	await page.getByRole("button", { name: "Continuer avec Google" }).click();
	await page.getByRole("button", { name: "Continuer comme Ruth" }).click();
	const love = row.locator("[data-choice=love]");
	await expect(love).toBeFocused();
	await expect(love).toHaveAttribute("aria-pressed", "false");
	await page.keyboard.press("Enter");
	await expect(love).toHaveAttribute("aria-pressed", "true");
	await expect(page.locator("#reply-text")).toHaveValue("On peut travailler ensemble.");
	await page.locator("#reply > button").first().click();
	await expect(page.locator(".messages")).toContainText("On peut travailler ensemble.");
	await expect(page.locator("#reply-text")).toHaveValue("");
	await page.locator("#reply-text").fill("Un texte privé");
	await page.goto("/fr/connexion");
	await page.getByRole("button", { name: "Se déconnecter" }).click();
	await page.goto("/fr/racines");
	await expect(page.locator("#reply-text")).toHaveValue("");
});

test("an upvote from a list resumes on that request only", async ({ page }) => {
	await page.goto("/fr/demandes");
	const up = page.locator(".feedback [data-choice=like]").first();
	const group = await up.locator("..").getAttribute("id");
	await up.click();
	await page.getByRole("button", { name: "Continuer avec Google" }).click();
	await page.getByRole("button", { name: "Continuer comme Émile" }).click();
	await expect(page.locator("#" + group + " [data-choice=like]")).toBeFocused();
	await expect(page.locator("[data-pending]")).toHaveCount(1);
	await page.reload();
	await expect(page.locator("[data-pending]")).toHaveCount(0);
});

test("cancelling two sign-ins keeps both drafts, even after the first cookie expires", async ({ page }) => {
	await page.goto("/fr/lecteur-d-arbres");
	await page.locator("#reply-text").fill("Ma première réponse.");
	await page.locator("#reply > button").first().click();
	await page.getByRole("link", { name: "Revenir au brouillon" }).click();
	await page.locator("#reply-text").fill("Ma réponse corrigée.");
	await page.getByText("J’utilise cette ressource").click();
	await page.locator("#review-text").fill("Mon deuxième brouillon.");
	await page.locator("[data-write=use] > button").first().click();
	await page.getByRole("link", { name: "Revenir au brouillon" }).click();
	await expect(page.locator("#reply-text")).toHaveValue("Ma réponse corrigée.");
	await expect(page.locator("#review-text")).toHaveValue("Mon deuxième brouillon.");
	await page.locator("#review-text").fill("Mon avis corrigé.");
	await page.context().clearCookies({ name: "wbo_contribution" });
	await page.goto("/en/tree-reader");
	await expect(page.locator("#review-text")).toHaveValue("Mon avis corrigé.");
	await expect(page.locator("#reply-text")).toHaveValue("Ma réponse corrigée.");
});

test("the plain add form finds an interrupted sign-in and the most recent edits", async ({ page }) => {
	await page.goto("/fr/ajouter");
	await page.locator("#title").fill("Girofle");
	await page.locator("#summary").fill("Un potager partagé.");
	await page.locator(".publish-row .primary").click();
	await expect(page).toHaveURL(/connexion/);
	await page.goto("/fr/ajouter");
	await expect(page.locator("#title")).toHaveValue("Girofle");
	await page.locator("#title").fill("Giroflée");
	await page.goto("/en/add");
	await expect(page.locator("#title")).toHaveValue("Giroflée");
	await page.getByRole("button", { name: "Discard this draft" }).click();
	await expect(page.locator("#title")).toHaveValue("");
	await page.goto("/fr/ajouter");
	await expect(page.locator("#title")).toHaveValue("");
});

test("guest repository imports survive interruption and only replace imported fields", async ({ page }) => {
	const pim = "https://github.com/OpenHerbier/pim";
	const atlas = "https://github.com/another/atlas";
	await page.route("**/actions/import", route => {
		const url = new URLSearchParams(route.request().postData()!).get("url");
		const json = url === pim
			? { title: "Pim", summary: "Plant index model.", license: "MIT", owner: "OpenHerbier", organization: true }
			: { title: "Atlas", summary: "A field atlas.", license: "Apache-2.0", owner: "another" };
		return route.fulfill({ json });
	});
	await page.goto("/fr/ajouter");
	const url = page.locator("#url");
	const title = page.locator("#title");
	const summary = page.locator("#summary");
	const license = page.locator("#license");
	await url.fill(atlas);
	await expect(license).toHaveValue("Apache-2.0");
	await page.reload();
	await url.fill(pim);
	await expect(title).toHaveValue("Pim");
	await expect(summary).toHaveValue("Plant index model.");
	await expect(license).toHaveValue("MIT");
	await expect(page.locator("#import-status")).toContainText("Organisation GitHub @OpenHerbier");
	await expect(page.locator("#import-status")).toContainText("Fiche préremplie");
	await summary.fill("Ma description.");
	await page.goto("/en/add");
	await url.fill(atlas);
	await expect(title).toHaveValue("Atlas");
	await expect(license).toHaveValue("Apache-2.0");
	await expect(summary).toHaveValue("Ma description.");
	await page.getByRole("button", { name: "Publish" }).click();
	await page.getByRole("button", { name: "Continue with Google" }).click();
	await page.getByRole("button", { name: "Continue as Ruth" }).click();
	await url.fill(pim);
	await expect(title).toHaveValue("Pim");
	await expect(license).toHaveValue("MIT");
	await expect(summary).toHaveValue("Ma description.");
	await license.fill("");
	await page.reload();
	await expect(license).toHaveValue("");
});

test("a guest leaving before the import starts gets the repository details on return", async ({ page }) => {
	await page.goto("/fr/ajouter");
	await page.locator("#url").evaluate((el: HTMLInputElement) => {
		el.value = "https://github.com/OpenHerbier/pim";
		el.dispatchEvent(new Event("input", { bubbles: true }));
		location.assign("/fr");
	});
	await expect(page).toHaveURL(/\/fr$/);
	await page.goto("/fr/ajouter");
	await expect(page.locator("#title")).toHaveValue("Pim");
	await expect(page.locator("#summary")).not.toHaveValue("");
});

test("older drafts identify imported fields by exact match without replacing the writer's text", async ({ page }) => {
	await page.goto("/fr/ajouter");
	await page.evaluate(() => localStorage.setItem("wbo-write:project", JSON.stringify({
		expires: Date.now() + 60000,
		values: { url: "https://github.com/OpenHerbier/pim", title: "Pim", summary: "Mes propres mots." },
	})));
	await page.reload();
	await expect(page.locator("#import-status")).toContainText("@OpenHerbier");
	await page.locator("#url").fill("https://github.com/another/atlas");
	await expect(page.locator("#title")).toHaveValue("Atlas");
	await expect(page.locator("#summary")).toHaveValue("Mes propres mots.");
});

test("a solution is suggested without a message, and the history and the news tell it", async ({ page }) => {
	await page.goto("/fr/registres-anciens-transcrits");
	await page.locator("#reply-text").fill("Cela pourrait aider.");
	await page.locator("#solve summary").click();
	const search = page.locator("#solve input[type=search]");
	await search.fill("petit");
	await expect(page.locator("#solve [role=option]").first()).toHaveText("Petit Relief · projet");
	await search.press("ArrowDown");
	await search.press("Enter");
	await page.getByRole("link", { name: "Proposer cette solution" }).click();
	await page.getByRole("button", { name: "Continuer avec Google" }).click();
	await page.getByRole("button", { name: "Continuer comme Émile" }).click();
	const messages = await page.locator(".messages li").count();
	await page.getByRole("button", { name: "Proposer cette solution" }).click();
	await expect(page.getByRole("status").first()).toContainText("La solution est ajoutée à la demande.");
	await expect(page.locator(".solutions")).toContainText("Petit Relief");
	// What was being written stays there, and nothing is published in the discussion.
	await expect(page.locator("#reply-text")).toHaveValue("Cela pourrait aider.");
	await expect(page.locator(".messages li")).toHaveCount(messages);
	await expect(page.locator("h1")).toContainText("demande");
	await page.locator(".tabs").getByText("Historique").click();
	await expect(page.locator(".journey")).toContainText("propose une solution pour");
	await expect(page.locator("summary", { hasText: "Mettre en service" })).toBeVisible();
	await page.goto("/fr/petit-relief");
	await expect(page.locator("main")).toContainText("Registres anciens transcrits");
	// The team of a project that needs the request reads it in the news.
	await page.getByRole("link", { name: "Mon compte" }).click();
	await page.getByRole("button", { name: "Changer de compte" }).click();
	await page.getByRole("button", { name: "Continuer avec Google" }).click();
	await page.getByRole("button", { name: "Continuer comme Ruth" }).click();
	await page.goto("/fr/nouveautes");
	await expect(page.locator("main")).toContainText("propose une solution pour");
});

test("a project published from a request becomes one of its solutions", async ({ page }) => {
	await page.goto("/en/join-between-relief-tiles");
	await page.locator("#solve summary").click();
	await page.locator("#solve a[href*='kind=project']").click();
	await expect(page.locator(".tagline")).toContainText("Join between relief tiles");
	await page.fill("#title", "Contour joiner");
	await page.fill("#summary", "Join map contours.");
	await page.locator(".publish-row .primary").click();
	await page.getByRole("button", { name: "Continue with Google" }).click();
	await page.getByRole("button", { name: "Continue as Ruth" }).click();
	await page.locator(".publish-row .primary").click();
	await expect(page).toHaveURL(/join-between-relief-tiles#solutions/);
	await expect(page.locator(".solutions")).toContainText("Contour joiner");
	await expect(page.locator(".messages li")).toHaveCount(0);
});

test("what a project lets others reuse also shows among the resources", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/ajouter?kind=project");
	await page.fill("#title", "Sentiers ouverts");
	await page.fill("#summary", "Un carnet de sentiers.");
	await page.getByLabel("API", { exact: true }).check();
	await page.locator(".publish-row .primary").click();
	await expect(page.getByRole("row", { name: /À réutiliser/ })).toContainText("API");
	for (const path of ["/fr/projets", "/fr/ressources", "/fr/ressources?type=api"]) {
		await page.goto(path);
		await expect(page.getByRole("link", { name: "Sentiers ouverts", exact: true }), path).toBeVisible();
	}
	await page.goto("/fr/sentiers-ouverts/modifier");
	await page.getByLabel("API", { exact: true }).uncheck();
	await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
	await expect(page.getByRole("row", { name: /À réutiliser/ })).toHaveCount(0);
});
