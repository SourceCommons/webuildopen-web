import { expect, type Page, test } from "@playwright/test";
import { signIn, visit } from "./helpers";

const PROMPTS = "/we-rate-your-prompts";
const SEED = `${PROMPTS}/00000000-0000-4000-8000-0000000000a1`;
const choose = async (page: Page, lang: "fr" | "en", name: string) => {
	await page.getByRole("button", { name: lang === "fr" ? "Continuer avec Google" : "Continue with Google" }).click();
	await page.getByRole("button", { name: `${lang === "fr" ? "Continuer comme" : "Continue as"} ${name}` }).click();
};
const file = (name: string, size = 20) => ({ name, mimeType: "text/plain", buffer: Buffer.alloc(size, "a") });

test("both pages show marked examples, the price and the free lists, in each language", async ({ page }) => {
	for (const [address, title, example, price, join] of [
		[`fr:${PROMPTS}`, "On évalue vos prompts", "exemple", "4,99", "M’inscrire sur la liste d’attente"],
		["en:/we-rate-your-projects", "We rate your projects", "example", "4.99", "Join the waiting list"],
	] as const) {
		await visit(page, address);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
		await expect(page.locator(".example")).toHaveCount(2);
		await expect(page.locator(".example-mark")).toHaveText([example, example]);
		await expect(page.locator(".examples")).toHaveAttribute("data-nosnippet", "");
		await expect(page.locator(".pro-price")).toContainText(price);
		await expect(page.getByRole("button", { name: join })).toBeVisible();
		const images = await page.locator(".example > img").evaluateAll((all) => all.map((one) => (one as HTMLImageElement).naturalWidth));
		expect(images.every((width) => width > 0)).toBe(true);
	}
	await visit(page, "fr:/group-builds");
	await page.getByRole("link", { name: "On évalue vos projets" }).click();
	await expect(page).toHaveURL(/we-rate-your-projects$/);
});

test("a guest writes a prompt, signs in, then publishes it on the page of its tag", async ({ page }) => {
	await visit(page, `fr:${PROMPTS}`);
	await page.getByRole("link", { name: "Publier un prompt" }).click();
	await page.getByLabel("Titre").fill("Relire un conte");
	await page.getByLabel("Votre prompt").fill("Tu relis un conte pour enfants.\nGarde le ton de l’auteur.");
	await page.getByRole("checkbox", { name: /généalogie/ }).check({ force: true });
	await page.getByRole("button", { name: "Publier", exact: true }).click();
	await expect(page).toHaveURL(/sign-in/);
	await choose(page, "fr", "Émile");
	// Nothing is published before a last look.
	await expect(page.getByLabel("Votre prompt")).toHaveValue(/Garde le ton/);
	await expect(page.getByRole("checkbox", { name: /généalogie/ })).toBeChecked();
	await page.getByRole("button", { name: "Publier", exact: true }).click();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Relire un conte");
	await expect(page.locator(".prompt-text .to-copy")).toContainText("Garde le ton");
	// One does not rate one's own prompt.
	await expect(page.getByText("Donner mon avis")).toHaveCount(0);
	await visit(page, "en:/tags/genealogy");
	await expect(page.locator(".prompt-list")).toContainText("Relire un conte");
	await expect(page.locator(".prompt-list")).toContainText("Read a parish register");

	await page.getByRole("link", { name: "Relire un conte" }).click();
	await page.getByRole("link", { name: "Edit the prompt" }).click();
	await page.getByLabel("Title").fill("Relire une fable");
	await page.getByRole("button", { name: "Save" }).click();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Relire une fable");
	await page.getByRole("link", { name: "Edit the prompt" }).click();
	await page.getByLabel(/Yes, I want to delete/).check();
	await page.getByRole("button", { name: "Delete this prompt" }).click();
	await expect(page.getByRole("status").first()).toHaveText("The prompt is deleted.");
	await expect(page.locator(".prompt-list")).not.toContainText("Relire une fable");
});

test("a guest rates a prompt, and finds the stars and the words again after signing in", async ({ page }) => {
	await visit(page, `en:${SEED}`);
	await expect(page.locator(".rating-average")).toHaveText("4.0");
	await page.getByRole("button", { name: "Publish" }).click();
	await expect(page.locator("#rate-error")).toContainText("give a rating or write a comment");
	await page.getByRole("radio", { name: "2 out of 5" }).check({ force: true });
	await page.getByLabel("Your comment").fill("It skips the margins.");
	await page.getByRole("button", { name: "Publish" }).click();
	await expect(page).toHaveURL(/sign-in/);
	// Writing again changes the rating that Émile already gave.
	await choose(page, "en", "Émile");
	await expect(page.getByRole("radio", { name: "2 out of 5" })).toBeChecked();
	await expect(page.getByLabel("Your comment")).toHaveValue("It skips the margins.");
	await page.locator("#rate").getByRole("button", { name: "Save" }).click();
	await expect(page.getByRole("status").first()).toHaveText("Your review is saved.");
	await expect(page.locator(".messages")).toContainText("It skips the margins.");
	await page.locator(".messages").getByText("delete", { exact: true }).last().click();
	await page.getByRole("button", { name: "Delete this review" }).last().click();
	await expect(page.getByRole("status").first()).toHaveText("The review is deleted.");
	await expect(page.locator(".messages")).not.toContainText("It skips the margins.");
});

test("choosing experts keeps the prompt private and joins the waiting list, which superadmins see", async ({ page }) => {
	await visit(page, `fr:${PROMPTS}/new`);
	await page.getByLabel("Titre").fill("Plan de niveau");
	await page.getByLabel("Votre prompt").fill("Dessine un niveau de jeu en trois étapes.");
	await page.getByRole("radio", { name: "Des experts vérifiés" }).check();
	await expect(page.getByText("Aucun paiement requis, aucun engagement.")).toBeVisible();
	await page.getByRole("button", { name: "M’inscrire sur la liste d’attente" }).click();
	await choose(page, "fr", "Ruth");
	await expect(page.getByRole("status").first()).toHaveText("Vous êtes sur la liste d’attente.");
	await expect(page.getByText("Ce prompt est privé.")).toBeVisible();
	await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", "noindex");
	const secret = new URL(page.url()).pathname;

	await visit(page, "fr:/pro");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Vous êtes sur la liste d’attente");
	await page.getByLabel(/De quelle expertise/).fill("Conception de niveaux");
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expect(page.getByLabel(/De quelle expertise/)).toHaveValue("Conception de niveaux");
	expect((await page.goto("/sign-in?tab=pro"))?.status()).toBe(403);

	await page.goto("/sign-in");
	await page.getByRole("button", { name: "Changer de compte" }).click();
	await signIn(page, "fr", "Émile", PROMPTS);
	await expect(page.locator("main")).not.toContainText("Plan de niveau");
	expect((await page.goto(secret))?.status()).toBe(404);
	await page.goto("/sign-in?tab=pro");
	await expect(page.locator(".account-list")).toContainText("Ruth");
	await expect(page.locator(".account-list")).toContainText("Conception de niveaux");
	await expect(page.locator(".account-list")).toContainText("1 prompt privé");
	await expect(page.locator(".account-list")).not.toContainText("Plan de niveau");
});

test("a guest joins the waiting list in one press, then leaves it", async ({ page }) => {
	await visit(page, "en:/we-rate-your-projects");
	await page.getByRole("button", { name: "Join the waiting list" }).click();
	await choose(page, "en", "Ruth");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("You are on the waiting list");
	await expect(page).toHaveURL(/\/pro$/);
	await visit(page, "en:/we-rate-your-projects");
	await expect(page.locator(".pro-offer")).toContainText("You are on the waiting list");
	await visit(page, "en:/pro");
	await page.getByRole("button", { name: "Leave the waiting list" }).click();
	await expect(page.getByRole("button", { name: "Join the waiting list" })).toBeVisible();
});

test("files wait in the browser, and a reached limit offers the choice of experts", async ({ page }) => {
	await visit(page, `en:${PROMPTS}/new`);
	const input = page.locator("input[type=file]");
	const list = page.locator(".prompt-files .file-list li");
	await input.setInputFiles([file("a.txt"), file("b.csv"), file("c.md")]);
	await expect(list).toHaveCount(3);
	await expect(page.locator(".file-status")).toContainText("Kept for 30 minutes in this browser");
	await input.setInputFiles(file("d.exe"));
	await expect(page.locator(".file-status")).toContainText("choose an image");
	await expect(list).toHaveCount(3);
	await page.reload();
	await expect(list).toHaveCount(3);
	await input.setInputFiles(file("e.txt"));
	await expect(page.locator(".file-status")).toContainText("limit reached, 3 files per prompt");
	await page.getByLabel("Title").fill("With files");
	await page.getByLabel("Your prompt").fill("Read these files.");
	await page.getByRole("button", { name: "Publish", exact: true }).click();
	await expect(page).toHaveURL(/\/new$/);
	await page.getByRole("button", { name: "Choose verified experts" }).click();
	await expect(page.locator(".file-status")).not.toContainText("limit reached");
	await expect(page.getByRole("button", { name: "Join the waiting list" })).toBeVisible();
	await page.getByRole("radio", { name: "Everyone" }).check();
	await expect(page.locator(".file-status")).toContainText("limit reached");
	await page.getByRole("button", { name: "Remove e.txt" }).click();
	await expect(page.locator(".file-status")).not.toContainText("limit reached");
});

test("waiting files leave the browser after their time, and when the person signs out", async ({ page }) => {
	const held = () => page.evaluate(async () => (await indexedDB.databases()).some(({ name }) => name === "wbo-prompt-files"));
	const attach = async () => {
		await visit(page, `en:${PROMPTS}/new`);
		await page.locator("input[type=file]").setInputFiles(file("a.txt"));
		await expect(page.locator(".file-status")).toContainText("Kept for 30 minutes in this browser");
	};
	await attach();
	expect(await held()).toBe(true);
	await page.evaluate(() => localStorage.setItem("wbo-files", String(Date.now() - 1)));
	await visit(page, "en:/about");
	await expect.poll(held).toBe(false);

	await signIn(page, "en", "Ruth", `${PROMPTS}/new`);
	await expect(page).toHaveURL(/\/new$/);
	await attach();
	await page.goto("/sign-in");
	expect(await held()).toBe(true);
	await page.getByRole("button", { name: "Switch account" }).click();
	await expect.poll(held).toBe(false);
});

test("a guest who turns out to be the author finds what they wrote, and why it stays out", async ({ page }) => {
	await visit(page, `en:${SEED}`);
	await page.getByLabel("Your comment").fill("My own prompt is great.");
	await page.getByRole("button", { name: "Publish" }).click();
	await choose(page, "en", "Ruth");
	await expect(page.locator("#rate")).toContainText("you cannot review your own work");
	await expect(page.locator("#rate")).toContainText("My own prompt is great.");
	await page.getByRole("button", { name: "Discard this draft" }).click();
	await expect(page.locator("#rate")).toHaveCount(0);
});

test("a project asks for reviews, receives one, then stops", async ({ page }) => {
	await visit(page, "fr:/we-rate-your-projects");
	await page.getByRole("link", { name: "Ajouter un projet" }).click();
	await page.getByLabel(/Nom/).first().fill("Cartes du ciel");
	await page.locator("#summary").fill("Dessine les constellations visibles depuis une ville.");
	await page.getByRole("button", { name: "Publier" }).click();
	await choose(page, "fr", "Ruth");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page.getByRole("status").first()).toHaveText("Ce projet peut recevoir des avis.");
	await expect(page.getByRole("button", { name: "Ne plus demander d’avis" })).toBeVisible();
	const project = new URL(page.url()).pathname;

	await page.goto("/sign-in");
	await page.getByRole("button", { name: "Changer de compte" }).click();
	await signIn(page, "fr", "Émile", "/we-rate-your-projects");
	await page.locator(".entries").getByRole("link", { name: "Cartes du ciel" }).click();
	await page.getByRole("radio", { name: "5 sur 5" }).check({ force: true });
	await page.getByLabel("Votre commentaire").fill("Très lisible la nuit.");
	await page.locator("#rate").getByRole("button", { name: "Publier" }).click();
	await expect(page.locator(".reviews .rating-average")).toHaveText("5,0");
	// The discussion stays last.
	const order = await page.locator("h2").evaluateAll((all) => all.map(({ id }) => id).filter((id) => ["reviews", "discussion"].includes(id)));
	expect(order).toEqual(["reviews", "discussion"]);

	await page.goto("/sign-in");
	await page.getByRole("button", { name: "Changer de compte" }).click();
	await signIn(page, "fr", "Ruth", "/news");
	await expect(page.getByRole("link", { name: "Émile a évalué Cartes du ciel" })).toBeVisible();
	await page.goto(project);
	await page.getByRole("button", { name: "Ne plus demander d’avis" }).click();
	await expect(page.locator(".reviews")).toContainText("Très lisible la nuit.");
	await expect(page.getByRole("button", { name: "Demander des avis" })).toBeVisible();
});

test("nothing overflows on a phone", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 740 });
	for (const path of [PROMPTS, "/we-rate-your-projects", SEED, `${PROMPTS}/new`, "/pro"]) {
		await visit(page, `fr:${path}`);
		expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(360);
	}
});
