import { expect, test } from "@playwright/test";
import { signIn, visit } from "./helpers";

test("format, publish and revise the same Markdown comment", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/racines");
	const reply = page.locator("#reply");
	const text = reply.locator("textarea");
	const select = async (value: string) => {
		await text.fill(value);
		await text.selectText();
	};
	await select("Essai");
	await reply.getByRole("button", { name: "Gras" }).click();
	await expect(text).toHaveValue("**Essai**");
	await text.press("Control+b");
	await expect(text).toHaveValue("Essai");
	await text.press("Control+u");
	await expect(text).toHaveValue("++Essai++");
	await select("première\nseconde");
	await reply.getByRole("button", { name: "Citation" }).click();
	await expect(text).toHaveValue("> première\n> seconde");
	await select("guide");
	await text.press("Control+k");
	await page.keyboard.insertText("https://example.org/a");
	await expect(text).toHaveValue("[guide](https://example.org/a)");
	const source = "**Test** *ici* ~~avant~~ ++après++ [guide](https://example.org/a) [[Vieux papiers]]\n\n> une citation\n\n`**code**` [non](javascript:alert(1)) <img src=x> ![pixel](https://example.org/p)";
	await text.fill(source);
	await reply.getByRole("button", { name: "Publier" }).click();
	const message = page.locator(".messages > li:target");
	await expect(message.locator("strong")).toHaveText("Test");
	await expect(message.locator("em")).toHaveText("ici");
	await expect(message.locator("del")).toHaveText("avant");
	await expect(message.locator("u")).toHaveText("après");
	await expect(message.locator("blockquote")).toHaveText("une citation");
	await expect(message.locator("code")).toHaveText("**code**");
	await expect(message.getByRole("link", { name: "guide" })).toHaveAttribute("href", "https://example.org/a");
	await expect(message.getByRole("link", { name: "Vieux papiers" })).toHaveAttribute("href", "/vieux-papiers");
	await expect(message.locator('a[href^="javascript:"], img[src="x"], img[src*="example.org"]')).toHaveCount(0);
	await message.getByText("modifier", { exact: true }).click();
	const edit = message.locator("textarea");
	await expect(edit).toHaveValue(source);
	await edit.fill("corrigé");
	await edit.selectText();
	await message.getByRole("button", { name: "Italique" }).click();
	await message.getByRole("button", { name: "Enregistrer" }).click();
	await expect(message.locator("em")).toHaveText("corrigé");
	await expect(message.locator("time")).toContainText("modifié");
});

test("request questions and Markdown survive language, sign-in, publication and edit", async ({ page }) => {
	await visit(page, "fr:/add?kind=missing");
	const fields = {
		title: "Inventaire botanique", summary: "Comparer les **plantes**.\n> Usage local", goal: "Chaque plante a son nom.",
		body: "Consulter [le guide](https://example.org/a).", already: "++Données++", todo: "~~Vérifier~~",
	};
	const questions = page.locator(".editor .field:has(textarea) > label");
	await expect(questions).toHaveCount(6);
	const before = await questions.allTextContents();
	await expect(page.locator("#body")).toBeHidden();
	await page.getByText("Préciser la demande (facultatif)").click();
	for (const [name, value] of Object.entries(fields)) await page.locator("#" + name).fill(value);
	await visit(page, "en:/add?kind=missing");
	await expect(page.locator("#body")).toBeVisible();
	await expect(page.locator("#body")).toHaveValue(fields.body);
	await expect(page.getByRole("button", { name: "Underline" })).toHaveCount(4);
	await visit(page, "fr:/add?kind=missing");
	await page.getByRole("button", { name: "Publier" }).click();
	await page.getByRole("button", { name: "Continuer avec Google" }).click();
	await page.getByRole("button", { name: "Continuer comme Ruth" }).click();
	for (const [name, value] of Object.entries(fields)) await expect(page.locator("#" + name)).toHaveValue(value);
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page.locator(".item-text strong")).toHaveText("plantes");
	await expect(page.locator(".item-text blockquote")).toHaveText("Usage local");
	await expect(page.locator(".item-text a[href='https://example.org/a']")).toHaveText("le guide");
	await expect(page.locator(".item-more u")).toHaveText("Données");
	await expect(page.locator(".item-more del")).toHaveText("Vérifier");
	await page.getByRole("link", { name: "Modifier", exact: true }).first().click();
	await expect(questions).toHaveText(before);
	for (const [name, value] of Object.entries(fields)) await expect(page.locator("#" + name)).toHaveValue(value);
	await page.locator("#todo").fill("Lire `README`");
	await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
	await expect(page.locator(".item-more code")).toHaveText("README");
	await visit(page, "fr:/requests");
	await expect(page.locator(".entry-summary strong")).toContainText("plantes");
});

test.describe("an existing discussion without JavaScript", () => {
	test.use({ javaScriptEnabled: false });

	test("only the author can revise the original from a translated page", async ({ page }) => {
		await signIn(page, "fr", "Ruth", "/transcribed-old-registers");
		const own = page.locator("#message-m1");
		await expect(page.locator("#message-m2 textarea[name=text]")).toHaveCount(0);
		await own.getByText("modifier", { exact: true }).click();
		const edit = own.locator("textarea[name=text]");
		await expect(edit).toHaveValue(/^I have 80 pages/);
		await edit.fill("I have **80 pages**.\n\n```\n++untouched++\n```");
		await own.getByRole("button", { name: "Enregistrer" }).click();
		// Wait for the redirected document before testing persistence across a reload.
		await expect(own.locator("strong")).toHaveText("80 pages");
		await page.reload();
		await expect(own.locator("strong")).toHaveText("80 pages");
		await expect(own.locator("pre code")).toHaveText("++untouched++");
	});
});
