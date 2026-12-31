import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("choose a page at the cursor and follow the reply from its mention", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/racines");
	const input = page.locator("#reply-text");
	await input.fill("Contact info@example.org");
	await expect(page.locator(".mention-menu:visible")).toHaveCount(0);
	await input.fill("Merci @emi");
	const choice = page.getByRole("option", { name: "Émile personne" });
	await expect(choice).toHaveAttribute("aria-selected", "true");
	await input.press("Enter");
	await expect(input).toHaveValue("Merci @emile ");
	await input.pressSequentially("et @vie");
	await page.getByRole("option", { name: "Vieux papiers projet" }).click();
	await page.locator("#reply").getByRole("button", { name: "Publier" }).click();
	const link = page.locator(".messages").getByRole("link", { name: "@Émile" });
	await expect(link).toBeVisible();
	const url = page.url();
	await link.click();
	const list = page.locator(".mention-list");
	await expect(list.locator("h2")).toHaveText("On en discute dans…");
	await list.getByRole("link", { name: "Racines projet" }).click();
	await expect(page).toHaveURL(url);
});

test("a public description links back, and editing it removes the reference", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/vieux-papiers/modifier");
	await page.locator("#summary").fill("Avec @raci");
	await page.getByRole("option", { name: "Racines projet" }).click();
	await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
	await page.getByRole("link", { name: "@Racines", exact: true }).click();
	const list = page.locator(".mention-list");
	await expect(list.locator("h2")).toHaveText("Présent dans…");
	await expect(list.getByRole("link", { name: "Vieux papiers projet" })).toBeVisible();
	await page.goto("/fr/vieux-papiers/modifier");
	await page.locator("#summary").fill("Autre description");
	await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
	await page.goto("/fr/racines");
	await expect(list).toHaveCount(0);
});

test("three discussions fit on mobile and the dialog opens all four", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 720 });
	await signIn(page, "en", "Ruth", "/en");
	for (const address of ["gedcom", "vieux-papiers", "petit-relief", "tree-reader"]) {
		await page.goto("/en/" + address);
		await page.locator("#reply-text").fill("We use @raci");
		await page.getByRole("option", { name: "Racines project" }).click();
		await page.locator("#reply").getByRole("button", { name: "Publish" }).click();
		await expect(page.locator(".messages a", { hasText: "@Racines" })).toBeVisible();
	}
	await page.goto("/en/racines");
	await expect(page.locator(".mention-list a:visible")).toHaveCount(3);
	await page.getByText("All discussions (4)").click();
	const dialog = page.getByRole("dialog");
	await expect(dialog.getByRole("link")).toHaveCount(4);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
	await page.keyboard.press("Escape");
	await expect(dialog).toHaveCount(0);
});
