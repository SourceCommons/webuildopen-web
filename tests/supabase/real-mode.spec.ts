import { expect, type Page, test } from "@playwright/test";

/** One story, told in order: each step needs the pages of the previous ones. */
test.describe.configure({ mode: "serial" });

async function signIn(page: Page, name: string, next: string) {
	const [path, button] = next.startsWith("/fr")
		? ["/fr/connexion", "Continuer avec GitHub"] : ["/en/sign-in", "Continue with GitHub"];
	await page.goto(`${path}?next=${encodeURIComponent(next)}`);
	await page.getByRole("button", { name: button }).click();
	await page.getByRole("link", { name }).click();
	await expect(page).toHaveURL(new RegExp(`${next.replace("?", "\\?")}$`));
}

test("an empty register can be read, and the demo door is closed", async ({ page, request }) => {
	await page.goto("/fr");
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
	await expect(page.getByText("Démo.")).toHaveCount(0);
	// No invented project, no list of active communities, and no empty list.
	await expect(page.getByText("Comment on construit en commun")).toBeVisible();
	await expect(page.locator(".example li")).toHaveCount(3);
	await expect(page.locator(".entries")).toHaveCount(0);
	await expect(page.getByRole("link", { name: "Communautés", exact: true })).toBeVisible();
	await expect(page.locator(".names")).toHaveCount(0);
	await page.goto("/en/resources");
	await expect(page.getByRole("navigation", { name: "Filter by type" })).toHaveCount(0);
	await expect(page.getByRole("link", { name: "View standards" })).toHaveAttribute("href", "/en/standards");
	await page.goto("/fr/connexion");
	await expect(page.getByRole("button", { name: "Continuer avec GitHub" })).toBeVisible();
	await expect(page.getByRole("button", { name: "Continuer avec X" })).toHaveCount(0);
	const elsewhere = await request.get("http://127.0.0.1:5198/fr/projets?type=code", { maxRedirects: 0 });
	expect([elsewhere.status(), elsewhere.headers().location]).toEqual([301, "http://localhost:5198/fr/projets?type=code"]);
	const csrf = await page.locator("input[name=csrf]").first().inputValue();
	const cookies = (await page.context().cookies()).map(({ name, value }) => `${name}=${value}`).join("; ");
	const answer = await request.post("/fr/connexion", {
		headers: { Origin: "http://localhost:5198", Cookie: cookies }, form: { csrf, account: "ruth" }, maxRedirects: 0,
	});
	expect(answer.status()).toBe(404);
});

test("Émile adds his project and what it lacks, in French", async ({ page }) => {
	const events: string[] = [];
	await page.route("**/actions/audience", async route => {
		events.push(...route.request().postDataJSON().events);
		await route.fulfill({ status: 204 });
	});
	await page.goto("/fr");
	await page.getByRole("button", { name: "Accepter" }).click();
	await signIn(page, "Émile", "/fr/ajouter");
	await expect.poll(() => events).toEqual(expect.arrayContaining(["sign_in_started", "sign_in_completed", "editor_opened"]));
	const cookies = await page.context().cookies();
	const auth = cookies.filter(({ name }) => name.startsWith("sb-"));
	expect(auth.length).toBeGreaterThan(0);
	for (const cookie of auth) expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax" });
	const signedIn = await page.request.get("/fr");
	expect(await signedIn.text()).not.toContain("Private Name");

	await page.getByRole("button", { name: /someone\/racines/ }).click();
	await expect(page.getByLabel("Nom", { exact: true })).toHaveValue("Racines");
	await expect(page.getByLabel("Licence")).toHaveValue("MIT");
	await expect(page.locator("#import-status a")).toHaveText("@someone");
	await page.getByLabel("Communautés").fill("Généalogie");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page).toHaveURL(/\/fr\/racines$/);
	await expect(page.locator(".facts a[href='https://github.com/someone']")).toHaveText("@someone");
	await expect(page.locator(".facts .address")).toHaveText("racines");
	await expect(page.locator(".facts .address .network-icon")).toHaveAttribute("src", "/providers/github.svg");
	await expect.poll(() => events).toContain("item_published");
	expect(events).toContain("publication_submitted");
	await page.reload();
	expect(events.filter(event => event === "item_published")).toHaveLength(1);
	await expect(page.getByRole("table", { name: "En bref" }).getByRole("link", { name: "Généalogie" })).toBeVisible();
	await page.getByRole("table", { name: "En bref" }).getByRole("link", { name: "Généalogie" }).click();
	await expect(page).toHaveURL("/genealogie");
	const sitemap = await (await page.request.get("/sitemap.xml")).text();
	// A community is listed from its first request.
	expect(sitemap).not.toContain("/genealogie</loc>");
	expect(sitemap).not.toMatch(/\/(espaces|spaces)\//);
	expect(sitemap).toMatch(/<loc>[^<]*\/fr\/racines<\/loc><lastmod>\d{4}-/);
	// Nothing there yet: search engines are not sent to an empty list.
	expect(sitemap).not.toContain("/fr/standards</loc>");
	await page.getByRole("link", { name: "Racines" }).click();
	await page.getByRole("link", { name: "Publier une demande pour ce projet" }).click();
	await page.getByLabel("Que recherchez-vous").fill("des registres anciens transcrits");
	const usage = "Retrouver les noms de famille dans les registres. ".repeat(7).slice(0, 319) + ".";
	await expect(page.getByLabel("Pour quel usage")).toHaveAttribute("maxlength", "320");
	await page.getByLabel("Pour quel usage").fill(usage);
	await page.getByLabel("Type", { exact: true }).selectOption("data");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page).toHaveURL(/\/fr\/registres-anciens-transcrits$/);
	await expect(page.locator(".item-text .lead")).toHaveText(usage);
	const listed = await (await page.request.get("/sitemap.xml")).text();
	expect(listed.match(/<loc>[^<]*\/genealogie<\/loc>/g)).toHaveLength(1);
	expect(listed).toMatch(/<loc>[^<]*\/genealogie\?lang=fr<\/loc><lastmod>\d{4}-/);
	await page.goto("/fr/registres-anciens-transcrits/modifier");
	await expect(page.locator("#summary")).toHaveValue(usage);
	await expect(page.locator("#summary")).toHaveAttribute("maxlength", "320");
	await page.goto("/fr/demandes");
	await expect(page.getByText("1 projet en a besoin")).toBeVisible();

	// Translated after the page was sent. The stand-in marks what it translated.
	await expect(async () => {
		await page.goto("/en/requests");
		await expect(page.getByRole("link", { name: "Registres anciens transcrits (en)" })).toBeVisible({ timeout: 500 });
		await page.goto("/en/projects");
		await expect(page.getByRole("link", { name: "Racines (en)" })).toBeVisible({ timeout: 500 });
	}).toPass();
	await page.getByRole("link", { name: "Racines (en)" }).click();
	await expect(page.locator(".item-text .original summary")).toHaveText("View original", { useInnerText: true });
	await expect(page.locator(".item-text .original summary")).toHaveAttribute("title", "Automatic translation from French");
});

test("Ruth meets the same missing piece, in English", async ({ page }) => {
	await signIn(page, "Ruth", "/en/registres-anciens-transcrits-en");
	await page.locator("#need summary").click();
	await page.locator("#need a").click();
	await page.getByLabel("Name").fill("Old papers");
	await page.getByLabel("Description").fill("read old handwriting");
	await page.getByRole("button", { name: "Publish" }).click();
	// The new project needs the request at once.
	await expect(page).toHaveURL(/registres-anciens-transcrits-en$/);
	const facts = page.getByRole("table", { name: "At a glance" });
	await expect(facts.getByRole("link", { name: "Old papers" })).toBeVisible();

	// Short prefixes and writes use the signed-in person's actual database permissions.
	await page.goto("/en/old-papers/edit");
	await page.locator("#body").fill("Work in progress");
	await page.locator("#link-query").fill("Rac");
	await page.locator("#related [role=option]").filter({ hasText: "Racines" }).click();
	await page.locator(".selected-page select").selectOption("out:uses");
	await page.getByRole("button", { name: "Add the link" }).click();
	await expect(page.locator(".linking [role=status]")).toContainText("The link has been added");
	await page.getByText("Remove a link").click();
	await page.locator("#unlink").selectOption({ label: "Old papers uses Racines (en)" });
	await page.locator(".linking details button").click();
	await expect(page.locator(".linking [role=status]")).toHaveText("The link is removed.");
	await expect(page.locator("#body")).toHaveValue("Work in progress");

	// Without accents, and without the exact words.
	await page.goto("/en/search?q=registre+ancien");
	await page.getByRole("main").getByRole("link", { name: "Registres anciens transcrits (en)" }).click();
	await expect(facts.getByRole("link", { name: "Racines" })).toBeVisible();
	await expect(facts.getByRole("link", { name: "Old papers" })).toBeVisible();
	await page.getByLabel("Your message").fill("I have 80 pages already checked.");
	await page.getByRole("button", { name: "Publish" }).click();
	await expect(page.getByText("Your message is published.")).toBeVisible();

	await expect(async () => {
		await page.goto("/fr/registres-anciens-transcrits");
		const original = page.locator(".messages li").filter({ hasText: "I have 80 pages" }).locator(".original summary");
		await expect(original).toHaveText("Voir l’original", { useInnerText: true, timeout: 500 });
		await expect(original).toHaveAttribute("title", "Traduction automatique de l’anglais");
	}).toPass();
	// One's own words and links can be taken back.
	await page.getByLabel("Votre message").fill("Envoyé trop vite.");
	await page.getByRole("button", { name: "Publier" }).click();
	await page.getByText("supprimer", { exact: true }).last().click();
	await page.getByRole("button", { name: "Supprimer mon message" }).last().click();
	await expect(page.getByText("Votre message est supprimé.")).toBeVisible();
	await expect(page.getByRole("listitem").filter({ hasText: "Envoyé trop vite." })).toHaveCount(0);
	await page.locator("#need summary").click();
	await page.getByRole("button", { name: /^Retirer .*Old papers.* de cette demande$/ }).click();
	await expect(page.getByText("Le lien est retiré.")).toBeVisible();
	await expect(page.getByRole("table", { name: "En bref" }).getByRole("link", { name: "Old papers" })).toHaveCount(0);
	await page.locator("#need summary").click();
	await page.getByRole("button", { name: "Ajouter mon projet", exact: true }).click();
	await expect(page.getByText("Le projet est ajouté à cette demande.")).toBeVisible();
	await page.getByRole("link", { name: "Mon compte" }).click();
	await page.getByRole("button", { name: "Se déconnecter" }).click();
	expect((await page.context().cookies()).filter(({ name }) => name.startsWith("sb-"))).toEqual([]);
	await expect(page.getByLabel("Votre message")).toBeVisible();
});

test("the piece gets translated, renamed, built, then confirmed", async ({ page }) => {
	await signIn(page, "Camille", "/en/registres-anciens-transcrits-en/edit");
	await page.locator("#title").fill("Transcribed old registers");
	await page.locator("#summary").fill("Names, dates and places read from old registers.");
	await page.getByRole("button", { name: "Save" }).click();
	await expect(page).toHaveURL(/\/en\/transcribed-old-registers$/);
	const former = await page.request.get("/en/registres-anciens-transcrits-en", { maxRedirects: 0 });
	expect([former.status(), former.headers().location]).toEqual([301, "/en/transcribed-old-registers"]);

	await page.locator(".tabs").getByText("History").click();
	await page.locator("summary", { hasText: "Go live" }).click();
	await page.getByLabel("Address of the result").fill("https://example.org/registers");
	await page.getByLabel("Type").selectOption("data");
	await page.getByRole("button", { name: "Go live" }).click();
	const facts = page.getByRole("table", { name: "At a glance" });
	await expect(facts.getByRole("row", { name: /Needed by/ })).toContainText("Racines");
	await page.goto("/en/transcribed-old-registers/history");
	await expect(page.getByRole("listitem").first()).toBeVisible();
	await page.goto("/en/changes");
	await expect(page.getByRole("main")).toContainText("Camille");

	await page.context().clearCookies();
	await signIn(page, "Émile", "/fr/registres-anciens-transcrits");
	await page.getByRole("button", { name: "Oui, ce projet l’utilise" }).click();
	const french = page.getByRole("table", { name: "En bref" });
	await expect(french.getByRole("row", { name: /Utilisé par/ })).toContainText("Racines");
	await expect(french.getByRole("row", { name: /Nécessaire à/ })).toContainText("Old papers");
});

test("a group build gathers a request, its tasks and a solution", async ({ page }) => {
	await signIn(page, "Émile", "/fr/ajouter?kind=missing");
	await page.fill("#title", "Anciens noms de lieux");
	await page.fill("#summary", "Pour placer un ancêtre.");
	await page.locator("#type").selectOption("data");
	await page.getByRole("button", { name: "Publier" }).click();
	await page.getByRole("link", { name: "Ouvrir un chantier" }).click();
	await expect(page.getByLabel("Anciens noms de lieux")).toBeChecked();
	await page.fill("#title", "Carte des ancêtres");
	await page.fill("#summary", "Une carte pour toutes les familles.");
	await page.fill("#goal", "Chaque lieu se retrouve.");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page.getByRole("status").first()).toContainText("Le chantier est ouvert.");
	const build = page.url();
	const section = page.locator(".build-sections > li").first();
	await expect(section.locator("h3")).toContainText("à commencer");

	await section.getByText("Ajouter une tâche").click();
	await section.getByRole("textbox", { name: "Tâche" }).fill("Choisir la licence");
	await section.getByRole("button", { name: "Ajouter", exact: true }).click();
	await section.getByRole("checkbox").click();
	await expect(section.getByRole("checkbox")).toHaveAttribute("aria-checked", "true");
	await expect(section.locator("h3")).toContainText("en cours");
	await section.getByText("Modifier", { exact: true }).click();
	await section.getByLabel("Réussi quand").fill("Chaque nom a ses années.");
	await section.getByRole("button", { name: "Enregistrer" }).click();
	await expect(section.locator(".goal")).toContainText("Chaque nom a ses années.");

	await section.getByText("Proposer une solution").click();
	await section.getByRole("link", { name: "Racines · projet" }).click();
	await section.getByRole("button", { name: "Proposer cette solution" }).click();
	await expect(section.locator(".solutions")).toContainText("Racines");
	await page.goto("/fr/anciens-noms-de-lieux/historique");
	await expect(page.locator(".journey")).toContainText("propose une solution pour");

	// A page published for the group build, and a project that lets others reuse a part.
	await page.goto(build);
	await page.getByRole("link", { name: "Publier une demande" }).click();
	await page.fill("#title", "Liste des abréviations");
	await page.fill("#summary", "Pour comprendre les actes.");
	await page.locator("#type").selectOption("data");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page.locator(".build-sections > li")).toHaveCount(2);
	await page.goto("/fr/racines/modifier");
	await page.getByLabel("API", { exact: true }).check();
	await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
	await page.goto("/fr/ressources?type=api");
	await expect(page.getByRole("main").getByRole("link", { name: "Racines", exact: true })).toBeVisible();

	// Someone else suggests and takes back, and cannot change the sections.
	await page.context().clearCookies();
	await signIn(page, "Ruth", "/fr/liste-des-abreviations");
	await page.locator("#solve summary").click();
	await page.locator("#solve .own-pages a").first().click();
	await page.getByRole("button", { name: "Proposer cette solution" }).click();
	await expect(page.locator(".solutions li")).toHaveCount(1);
	await page.getByRole("button", { name: /Retirer la proposition/ }).click();
	await expect(page.locator(".solutions")).toHaveCount(0);
	await page.goto(build);
	await expect(page.locator(".build-sections").getByText("Marquer comme résolu")).toHaveCount(0);

	await page.context().clearCookies();
	await signIn(page, "Émile", "/fr/chantiers");
	await page.getByRole("link", { name: "Carte des ancêtres" }).click();
	await section.getByRole("button", { name: "Marquer comme résolu" }).click();
	await expect(section.locator("h3")).toContainText("résolu");
	await expect(page.locator(".progress").first()).toContainText("2 sections, 1 résolue");
	await section.getByRole("button", { name: "Rouvrir" }).click();
	const last = page.locator(".build-sections > li").last();
	await last.getByText("Modifier", { exact: true }).click();
	await last.getByRole("button", { name: "Retirer du chantier" }).click();
	await expect(page.locator(".build-sections > li")).toHaveCount(1);
});

test("Émile says who he is, and the site translates it", async ({ page }) => {
	await signIn(page, "Émile", "/fr/emile");
	await page.getByRole("link", { name: "Compléter mon profil" }).click();
	await page.getByRole("link", { name: "Supprimer mon compte" }).click();
	await expect(page.locator("#delete-account input[name=sure]")).toHaveAttribute("required", "");
	await expect(page.locator("#delete-account button[value=delete]")).toBeVisible();
	await page.getByRole("link", { name: "Modifier mon profil" }).click();
	await expect(page.locator(".animals img")).toHaveCount(4);
	const chosen = await page.locator(".animals img").nth(2).getAttribute("src");
	await page.getByRole("radio", { name: /sur fond/ }).nth(2).check();
	await page.getByLabel("Description").fill("Fait de la généalogie.");
	await page.getByLabel("Site ou page personnelle").fill("https://example.org/emile");
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expect(page.locator("h1 img")).toHaveAttribute("src", chosen ?? "");
	await expect(page.getByText("Fait de la généalogie.")).toBeVisible();
	await expect(async () => {
		await page.goto("/en/emile");
		await expect(page.locator(".item-text .original summary")).toHaveText("View original", { useInnerText: true, timeout: 500 });
		await expect(page.getByRole("heading", { level: 1 })).toContainText("Émile");
	}).toPass();
});

test("only participants can see private mail and only the author can change it", async ({ page, browser, request }) => {
	await signIn(page, "Émile", "/fr/ruth");
	await expect(page.locator("#reply")).toHaveCount(0);
	await page.getByRole("link", { name: "Écrire un message privé" }).click();
	const url = page.url();
	const headers = (await page.reload())!.headers();
	expect(headers["cache-control"]).toContain("no-store");
	expect(headers["x-robots-tag"]).toContain("noindex");
	for (const route of ["messages.data", "Messages"]) {
		const response = await page.request.get(url.replace("messages?", route + "?"));
		expect(response.headers()["cache-control"]).toContain("no-store");
		expect(response.headers()["x-robots-tag"]).toContain("noindex");
	}
	const recipient = await browser.newPage();
	const signals: string[] = [];
	recipient.on("websocket", (socket) => {
		if (socket.url().endsWith("/actions/live")) socket.on("framereceived", ({ payload }) => signals.push(String(payload)));
	});
	await signIn(recipient, "Ruth", "/fr");
	await expect(recipient.getByRole("link", { name: "Messages", exact: true })).toBeVisible();
	await page.getByLabel("Votre message privé").fill("Première idée");
	await page.getByRole("button", { name: "Envoyer", exact: true }).click();
	await expect(page.locator(".messages p")).toHaveText("Première idée");
	await page.locator(".messages summary").getByText("modifier").click();
	await page.locator(".messages textarea").fill("Deuxième idée");
	await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
	await expect(page.locator(".messages p")).toHaveText("Deuxième idée");
	expect((await request.get(url, { maxRedirects: 0 })).status()).toBe(303);
	for (const path of ["/fr/ruth", "/fr/ruth.md", "/fr/modifications"]) {
		expect(await (await request.get(path)).text()).not.toContain("Deuxième idée");
	}
	await expect(page.getByRole("link", { name: "Messages", exact: true })).toBeVisible();
	await expect.poll(() => signals.length).toBeGreaterThan(0);
	expect(signals.every((value) => value === "changed")).toBe(true);
	await recipient.getByRole("link", { name: "Messages (1)" }).click();
	await expect(recipient.locator(".inbox .unread")).toContainText("1 non lu");
	await recipient.reload();
	await expect(recipient.getByRole("link", { name: "Messages (1)" })).toBeVisible();
	await recipient.locator(".messages a").getByText("Émile").click();
	await expect(recipient.locator(".messages p")).toHaveText("Deuxième idée");
	await expect(recipient.locator(".messages form")).toHaveCount(0);
	await recipient.getByRole("link", { name: "Messages", exact: true }).click();
	await expect(recipient.locator(".inbox .unread")).toHaveCount(0);
	await recipient.locator(".messages a").getByText("Émile").click();
	await recipient.getByLabel("Votre message privé").fill("Brouillon à conserver");
	await page.locator(".messages summary").getByText("supprimer").click();
	await page.getByRole("button", { name: "Supprimer mon message" }).click();
	await expect(page.locator(".messages li")).toHaveCount(0);
	await expect(recipient.locator(".messages li")).toHaveCount(0);
	await page.getByLabel("Votre message privé").fill("Dernière idée");
	await page.getByRole("button", { name: "Envoyer", exact: true }).click();
	await expect(recipient.locator(".messages p")).toHaveText("Dernière idée");
	await expect(recipient.getByLabel("Votre message privé")).toHaveValue("Brouillon à conserver");
	await expect(recipient.getByRole("link", { name: "Messages", exact: true })).toBeVisible();
	await recipient.close();
});

test("refusals are explained, not crashes", async ({ page }) => {
	await signIn(page, "Camille", "/fr/racines");
	await expect(page.getByRole("button", { name: "Devenir propriétaire" })).toHaveCount(0);
	await page.goto("/fr/ajouter");
	await page.getByLabel("Nom", { exact: true }).fill("Racine");
	await page.getByLabel("Description").fill("essayer");
	await page.getByRole("button", { name: "Publier" }).click();
	const warning = page.getByText("Déjà sur le site");
	await expect(warning.getByRole("link", { name: "Racines" })).toBeVisible();

	await page.goto("/fr/registres-anciens-transcrits");
	await page.getByText("signaler", { exact: true }).last().click();
	await page.getByLabel("Motif du signalement").last().fill("Essai");
	await page.getByRole("button", { name: "Signaler le message" }).last().click();
	await expect(page.getByText("Merci, le message a été signalé.")).toBeVisible();
	await expect(page.getByText(/Message signalé/)).toBeVisible();
});

/** One blue pixel. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==", "base64");

test("Ruth reads her news, sends her photo, then deletes her project", async ({ page }) => {
	await signIn(page, "Ruth", "/fr/projets");
	await page.getByRole("link", { name: /^Nouveautés \(\d+\)$/ }).click();
	await expect(page.getByRole("main")).toContainText("Camille");
	await page.goto("/fr");
	await expect(page.getByRole("link", { name: "Nouveautés", exact: true })).toBeVisible();

	await page.goto("/fr/ruth/modifier");
	await page.locator(".photo-upload summary").click();
	await page.getByLabel("Photo à utiliser").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PIXEL });
	await page.getByRole("button", { name: "Utiliser cette photo" }).click();
	await expect(page.getByRole("radio", { name: "Ma photo" })).toBeChecked();
	await page.goto("/fr/ruth");
	const photo = page.locator("h1 img");
	await expect(photo).toHaveAttribute("src", /^\/photos\/[0-9a-f-]+\?v=[0-9a-f]{8}$/);
	expect((await page.request.get(await photo.getAttribute("src") ?? "")).headers()["content-type"]).toBe("image/png");
	await page.goto("/fr/ruth/modifier");
	await page.getByRole("button", { name: "Retirer la photo envoyée" }).click();
	await expect(page.getByRole("radio", { name: "Ma photo" })).toHaveCount(0);

	await page.goto("/fr/old-papers/modifier");
	await page.locator(".manage-link a").click();
	await page.getByText("Supprimer cette page", { exact: true }).click();
	await page.getByLabel("Oui, je veux supprimer cette page").check();
	await page.getByRole("button", { name: "Supprimer la page" }).click();
	await expect(page.getByText("La page est supprimée.")).toBeVisible();
	expect((await page.request.get("/fr/old-papers")).status()).toBe(404);
});

// The test stand-in for Cloudflare Images forwards bytes unchanged. Use an actual 720 by 360 WebP.
const landscape = {
	name: "screen.webp", mimeType: "image/webp",
	buffer: Buffer.from("UklGRi4AAABXRUJQVlA4TCEAAAAvz8JZAAdQrIqUuf8BAEX6/58i+p/63//+97///e//SgEA", "base64"),
};

test("a project screenshot is shown above the description and can be replaced or removed", async ({ page, request }) => {
	await page.goto("/fr/ajouter");
	await page.locator("#title").fill("Belvédère");
	await page.locator("#summary").fill("Compare les panoramas.");
	const paste = page.getByRole("button", { name: "Coller l’image ici" });
	await paste.focus();
	await paste.evaluate((element, bytes) => {
		const clipboardData = new DataTransfer();
		clipboardData.items.add(new File([new Uint8Array(bytes)], "screen.webp", { type: "image/webp" }));
		element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true }));
	}, [...landscape.buffer]);
	await expect(page.locator(".image-field canvas")).toBeVisible();
	await expect(page.locator("#image")).toHaveValue(/screen.webp$/);
	await page.goto("/en/add?kind=project");
	await expect(page.locator("#title")).toHaveValue("Belvédère");
	await expect(page.locator(".image-field canvas")).toBeVisible();
	await page.goto("/fr/ajouter");
	await expect(page.locator("#image")).toHaveValue(/screen.webp$/);
	const guestPost = page.waitForRequest(r => r.method() === "POST" && r.url().endsWith("/fr/ajouter"));
	await page.getByRole("button", { name: "Publier" }).click();
	expect((await guestPost).headers()["content-type"]).toContain("application/x-www-form-urlencoded");
	expect((await guestPost).postData()).not.toContain("screen.webp");
	await expect(page).toHaveURL(/connexion\?next=/);
	const second = await page.context().newPage();
	await second.goto("/fr/ajouter?kind=resource");
	await second.locator("#image").setInputFiles(landscape);
	await second.locator("[data-clear-image]").click();
	await second.close();
	await page.getByRole("link", { name: "Revenir au brouillon" }).click();
	await expect(page.locator(".image-field canvas")).toBeVisible();
	const imageExpiry = () => page.evaluate(() => {
		const key = Object.keys(localStorage).find(name => name.startsWith("wbo-draft-image:"));
		return key ? Number(localStorage.getItem(key)) : 0;
	});
	const firstExpiry = await imageExpiry();
	expect(firstExpiry).toBeGreaterThan(0);
	await page.getByRole("button", { name: "Publier" }).click();
	await expect.poll(imageExpiry).toBeGreaterThan(firstExpiry);
	await page.getByRole("button", { name: "Continuer avec GitHub" }).click();
	await page.getByRole("link", { name: "Émile" }).click();
	await expect(page.locator("#title")).toHaveValue("Belvédère");
	await expect(page.locator("#image")).toHaveValue(/screen.webp$/);
	await expect(page.locator(".image-field canvas")).toBeVisible();
	expect((await request.get("/fr/belvedere")).status()).toBe(404);
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page).toHaveURL(/\/fr\/belvedere$/);
	await expect.poll(imageExpiry).toBe(0);
	const img = page.locator(".item-text > .item-image:has(+ .lead) img");
	await expect(img).toBeVisible();
	const first = (await img.getAttribute("src"))!;
	const shared = await page.locator('meta[property="og:image"]').getAttribute("content");
	const [, , id, version] = first.split("/");
	expect(new URL(shared!).pathname).toBe(`/images/share/fr/${id}`);
	expect(new URL(shared!).searchParams.get("image")).toBe(version);
	const card = await request.get(shared!);
	expect(card.headers()["content-type"]).toBe("image/png");
	const bytes = await card.body();
	expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
	const downloaded = await request.get(first);
	expect(downloaded.headers()["content-type"]).toBe("image/webp");
	expect(downloaded.headers()["content-security-policy"]).toContain("sandbox");
	expect(downloaded.headers()["x-content-type-options"]).toBe("nosniff");
	expect(await downloaded.body()).toEqual(landscape.buffer);
	await page.setViewportSize({ width: 360, height: 740 });
	const size = await img.boundingBox();
	expect(size!.width).toBeLessThan(360);
	expect(size!.width / size!.height).toBeCloseTo(16 / 9, 1);
	await img.click();
	const zoom = page.getByRole("dialog");
	await expect(zoom).toBeVisible();
	await expect(zoom.locator("img")).toHaveAttribute("src", first);
	await page.keyboard.press("Escape");
	await expect(zoom).toHaveCount(0);
	await expect(page.locator(".item-image")).toBeFocused();
	await page.getByRole("link", { name: "Modifier", exact: true }).click();
	await page.locator(".image-field .item-image").click();
	await zoom.getByRole("button", { name: "Fermer" }).click();
	await expect(zoom).toHaveCount(0);
	await page.getByLabel("Remplacer l’image").setInputFiles(landscape);
	await page.locator("#title").fill("   ");
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expect(page.locator("#image-hint")).toContainText("sélectionnez-la à nouveau");
	await page.locator("#title").fill("Belvédère");
	await page.getByLabel("Remplacer l’image").setInputFiles(landscape);
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expect(img).toBeVisible();
	expect(await img.getAttribute("src")).not.toEqual(first);
	expect((await request.get(first)).status()).toBe(404);
	await page.getByRole("link", { name: "Modifier", exact: true }).click();
	await page.getByLabel("Retirer l’image").check();
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expect(page).toHaveURL(/\/fr\/belvedere$/);
	await expect(img).toHaveCount(0);
});

test("a resource can use the paste button and fall back to the keyboard if reading is denied", async ({ page }) => {
	await signIn(page, "Émile", "/en/add?kind=resource");
	const paste = page.getByRole("button", { name: "Paste image here" });
	await page.evaluate((bytes) => {
		const image = new Blob([new Uint8Array(bytes)], { type: "image/webp" });
		let denied = true;
		Object.defineProperty(navigator, "clipboard", { value: {
			async read() {
				if (denied) {
					denied = false;
					throw new DOMException("Denied", "NotAllowedError");
				}
				return [{ types: [image.type], getType: async () => image }];
			},
		} });
	}, [...landscape.buffer]);
	await paste.click();
	await expect(page.locator(".image-field [role=status]")).toContainText("Ctrl");
	await paste.click();
	await expect(page.locator(".image-field canvas")).toBeVisible();
	await page.getByRole("button", { name: "Image preview" }).click();
	await expect(page.locator("dialog canvas")).toHaveAttribute("width", "720");
	await page.keyboard.press("Escape");
	await expect(page.locator("dialog")).toHaveCount(0);
	await expect(page.locator("#image")).toHaveValue(/image.webp$/);
});

test("a file over 5 MB gets a clear explanation before the upload is processed", async ({ page }) => {
	await signIn(page, "Émile", "/fr/ajouter");
	const answer = await page.request.post("/fr/ajouter", {
		headers: { Origin: "http://localhost:5198" },
		multipart: { image: { ...landscape, buffer: Buffer.alloc(6 * 1024 * 1024) } },
	});
	expect(answer.status()).toBe(413);
	expect(await answer.text()).toMatch(/5\sMo maximum/);
});

test("a resource can be illustrated after publication, even from its other language", async ({ page }) => {
	await signIn(page, "Émile", "/fr/ajouter?kind=resource");
	await page.locator("#title").fill("Altitudes");
	await page.locator("#summary").fill("Mesure les reliefs.");
	await page.locator("#type").selectOption("data");
	await page.locator("#url").fill("https://example.org/altitudes");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page).toHaveURL(/\/fr\/altitudes$/);
	await page.locator(".language-choice summary").click();
	await page.getByRole("contentinfo").getByRole("link", { name: "English", exact: true }).click();
	await page.getByRole("link", { name: "Edit", exact: true }).click();
	await page.getByLabel("Add an image").setInputFiles(landscape);
	await page.getByRole("button", { name: "Save", exact: true }).click();
	await expect(page.locator(".item-image img")).toBeVisible();
	await page.goto("/fr/altitudes");
	await expect(page.locator(".item-image img")).toBeVisible();
});

test("email links are sent, or their limit explained", async ({ page }) => {
	await page.goto("/fr/connexion");
	await page.getByLabel("Ou recevoir un lien de connexion par courriel").fill("someone@example.org");
	await page.getByRole("button", { name: "Envoyer le lien" }).click();
	await expect(page.getByText("Le lien de connexion est envoyé.")).toBeVisible();
	await page.getByLabel("Ou recevoir un lien de connexion par courriel").fill("slow@example.org");
	await page.getByRole("button", { name: "Envoyer le lien" }).click();
	await expect(page.getByText(/trop de tentatives/)).toBeVisible();
	await page.goto("/auth/callback?code=stolen&next=https://evil.example");
	await expect(page).toHaveURL(/localhost:5198\/(fr|en)\//);
	await expect(page.getByText(/tentative de connexion a expiré|sign-in attempt has expired/)).toBeVisible();
});

test("switching Google accounts replaces the private identity and keeps the search", async ({ page }) => {
	await page.goto("/fr/recherche?q=ancien");
	await page.getByRole("link", { name: "Se connecter", exact: true }).click();
	for (const name of ["Alice", "Bob"]) {
		await page.getByRole("button", { name: "Continuer avec Google" }).click();
		expect(new URL(page.url()).searchParams.get("prompt")).toBe("select_account");
		await page.getByRole("link", { name }).click();
		await expect(page).toHaveURL(/\/fr\/recherche\?q=ancien$/);
		await expect(page.locator("body")).not.toContainText("@example.org");
		const response = await page.getByRole("link", { name: "Mon compte" }).getAttribute("href");
		const account = await page.goto(response!);
		expect(account?.headers()["cache-control"]).toContain("no-store");
		await expect(page.locator(".identity")).toContainText(`${name.toLowerCase()}@example.org`);
		await expect(page.locator(".identity")).not.toContainText("Private Name");
		if (name === "Alice") {
			await page.getByRole("button", { name: "Changer de compte" }).click();
			await expect(page.locator("body")).not.toContainText("alice@example.org");
		} else {
			await expect(page.locator("body")).not.toContainText("alice@example.org");
			await page.getByRole("link", { name: "Voir mon profil public" }).click();
			await expect(page.locator("body")).not.toContainText("bob@example.org");
		}
	}
});

test("a cancelled sign-in keeps a request private and a second attempt restores it", async ({ page }) => {
	await page.goto("/fr/ajouter?kind=missing");
	await page.getByLabel("Que recherchez-vous").fill("des points de recharge");
	await page.getByLabel("Pour quel usage").fill("Préparer mon trajet");
	await page.getByLabel("Type", { exact: true }).selectOption("data");
	await page.getByRole("button", { name: "Publier" }).click();
	expect(page.url()).not.toContain("recharge");
	await page.getByRole("button", { name: "Continuer avec Google" }).click();
	await page.goto("/auth/callback?error=access_denied");
	await expect(page.getByRole("status")).toContainText("Connexion annulée");
	await page.locator(".language-choice summary").click();
	await page.getByRole("contentinfo").getByRole("link", { name: "English", exact: true }).click();
	await page.getByRole("button", { name: "Continue with Google" }).click();
	await page.getByRole("link", { name: "Alice" }).click();
	await expect(page).toHaveURL(/\/en\/add\?kind=missing&draft=/);
	await expect(page.locator("#title")).toHaveValue("des points de recharge");
	await expect(page.locator("#summary")).toHaveValue("Préparer mon trajet");
	await expect(page.locator("#lang")).toHaveValue("auto");
	await expect(page.locator("#type")).toHaveValue("data");
	expect(await (await page.request.get("/fr/demandes")).text()).not.toContain("recharge");
	await page.getByRole("button", { name: "Discard this draft" }).click();
	await expect(page.locator("#title")).toHaveValue("");
});

test("deleting my account requires confirmation and removes my session, profile and uploaded photo", async ({ page }) => {
	await signIn(page, "Camille", "/en/camille/edit");
	await page.locator(".photo-upload summary").click();
	await page.getByLabel("Photo to use").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PIXEL });
	await page.getByRole("button", { name: "Use this photo" }).click();
	const photo = await page.locator(".pictures img").first().getAttribute("src");
	expect(photo).toMatch(/^\/photos\//);
	await page.getByRole("link", { name: "Delete my account" }).click();
	const deleteButton = page.getByRole("button", { name: "Delete my account" });
	await deleteButton.click();
	await expect(page.getByRole("checkbox")).toBeFocused();
	const csrf = await page.locator("#delete-account input[name=csrf]").inputValue();
	const refused = await page.request.post("/en/sign-in", {
		headers: { Origin: new URL(page.url()).origin }, form: { csrf, intent: "delete" },
	});
	expect(refused.status()).toBe(400);
	expect((await page.request.get("/en/camille")).status()).toBe(200);
	await page.getByRole("checkbox").check();
	await deleteButton.click();
	await expect(page.getByText("Your account has been deleted.")).toBeVisible();
	expect((await page.context().cookies()).filter((one) => one.name.startsWith("sb-"))).toEqual([]);
	expect((await page.request.get("/en/camille")).status()).toBe(404);
	expect((await page.request.get(photo!)).status()).toBe(404);
	expect((await page.request.get("/en/emile")).status()).toBe(200);
});

test("a Google profile links GitHub privately and retains its own page", async ({ page }) => {
	await page.goto("/en/sign-in");
	await page.getByRole("button", { name: "Continue with Google" }).click();
	await page.getByRole("link", { name: "Bob" }).click();
	await page.goto("/en/sign-in");
	const profile = page.locator(".auth-panel a[href^='/en/']").first();
	const before = await profile.getAttribute("href");
	const link = page.getByRole("button", { name: "Link my GitHub account" });
	await link.click();
	await page.goto("/auth/callback?error=access_denied");
	await expect(page.getByText("You cancelled the request.")).toBeVisible();
	await link.click();
	await page.getByText("Confirm GitHub").click();
	await expect(page.getByText("GitHub linked")).toBeVisible();
	await expect(page.getByText("@example-github")).toBeVisible();
	await expect(profile).toHaveAttribute("href", before!);
	await expect(link).toHaveCount(0);
	await page.goto(before!);
	await expect(page.locator("body")).not.toContainText("example-github");
	await page.getByRole("link", { name: "Edit", exact: true }).click();
	await expect(page.locator("#contact-links option")).toHaveAttribute("value", "https://github.com/example-github");
	await expect(page.locator("#url")).toHaveValue("");
});

test("one account can write in either language regardless of the page language", async ({ page }) => {
	await signIn(page, "Émile", "/en/add");
	await page.getByLabel("Name").fill("Storigin");
	await page.getByLabel("Description").fill("Transforme l’export de votre arbre généalogique en atlas illustré de vos ancêtres.");
	await page.getByRole("button", { name: "Publish" }).click();
	await expect(async () => {
		await page.goto("/en/projects");
		await expect(page.getByRole("link", { name: "Storigin (en)" })).toBeVisible({ timeout: 500 });
	}).toPass();
	await page.getByRole("link", { name: "Storigin (en)" }).click();
	await expect(page.locator(".item-text .original summary")).toHaveAttribute("title", "Automatic translation from French");
	await page.goto("/fr/storigin");
	await expect(page.locator(".item-text .original")).toHaveCount(0);
	await page.goto("/fr/ajouter");
	await page.getByLabel("Nom", { exact: true }).fill("Orchard");
	await page.getByLabel("Description").fill("Find nearby orchards and share them with your friends.");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(async () => {
		await page.goto("/fr/projets");
		await expect(page.getByRole("link", { name: "Orchard (fr)" })).toBeVisible({ timeout: 500 });
	}).toPass();
	await page.goto("/en/orchard");
	await expect(page.locator(".item-text .original")).toHaveCount(0);
});

test("visits and reactions are public, the account's choice is private", async ({ page, request }) => {
	const address = "/fr/storigin";
	// Simulate a different network from the reader in the previous test.
	const headers = { "CF-Connecting-IP": "192.0.2.31", "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", "Sec-Fetch-Dest": "document" };
	const count = async (extra: Record<string, string>) => {
		const response = await request.get(address, { headers: { ...headers, ...extra } });
		return Number((await response.text()).match(/class="visits">.*?([0-9]+) vue/)?.[1] ?? 0);
	};
	const before = await count({ "Sec-Purpose": "prefetch" });
	expect(await Promise.all([count({}), count({}), count({})])).toEqual(Array(3).fill(before + 1));
	const english = await request.get("/en/storigin", { headers });
	expect(await english.text()).toContain(`${before + 1} view`);
	expect(await count({ "User-Agent": "Googlebot", "CF-Connecting-IP": "192.0.2.32" })).toBe(before + 1);
	expect(await count({ "CF-Connecting-IP": "192.0.2.32" })).toBe(before + 2);
	await signIn(page, "Ruth", address);
	const row = page.locator(".actions-row.full .feedback");
	await row.locator("summary").hover();
	await row.getByRole("button", { name: /J’aime/ }).click();
	await expect(row.locator("[aria-pressed=true]")).toHaveAccessibleName(/J’aime.*1/);
	await row.getByRole("button", { name: /Merci/ }).click();
	await expect(row.locator("[aria-pressed=true]")).toHaveAccessibleName(/Merci.*1/);
	await row.getByRole("button", { name: /J’adore/ }).click();
	await expect(row.locator("[aria-pressed=true]")).toHaveAccessibleName(/J’adore.*1/);
	await page.goto("/en/projects");
	const list = page.locator(".entries > li").filter({ hasText: "Storigin" });
	await expect(list.locator(".total-reactions b")).toHaveText("1");
	await list.locator(".reactions").hover();
	await expect(list.locator("[aria-pressed=true]")).toHaveAccessibleName(/Love.*1/);
	const publicView = await request.get("/en/projects");
	expect(await publicView.text()).toMatch(/alt="Love"[^>]*><b>1<\/b>/);
	await list.locator("[aria-pressed=true]").click();
	await expect(list.locator("[data-choice=love] b")).toHaveText("");
	await expect(list.locator(".total-reactions b")).toHaveText("");
});

test("discarding a text and a picture together leaves the resource form blank", async ({ page }) => {
	await page.goto("/fr/ajouter?kind=resource");
	await page.locator("#title").fill("Document illustré");
	await page.locator("#image").setInputFiles(landscape);
	await expect(page.locator(".image-field canvas")).toBeVisible();
	await page.reload();
	await expect(page.locator("#image")).toHaveValue(/screen.webp$/);
	await page.getByRole("button", { name: "Effacer ce brouillon" }).click();
	await expect(page.locator("#title")).toHaveValue("");
	await page.reload();
	await expect(page.locator("#title")).toHaveValue("");
	await expect(page.locator("#image")).toHaveValue("");
	expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("wbo-")))).toEqual([]);
});

test("replacing the picture while checking similar projects survives returning to the form", async ({ page }) => {
	await signIn(page, "Ruth", "/fr/ajouter");
	await page.locator("#title").fill("Storigin");
	await page.locator("#summary").fill("Explorer d’autres archives.");
	await page.locator("#image").setInputFiles(landscape);
	await page.locator(".publish-row .primary").click();
	await expect(page.locator("h1")).toHaveText("Avant de publier");
	await expect(page.locator("#image")).toHaveValue(/screen.webp$/);
	await page.locator("#image").setInputFiles({ ...landscape, name: "second.webp" });
	await page.getByRole("button", { name: "Revenir au formulaire" }).click();
	await expect(page.locator("#image")).toHaveValue(/second.webp$/);
});
