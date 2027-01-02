import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("the recipient edits a private draft before publishing it", async ({ page }) => {
	const inbox = "/fr/nouveautes/brouillons";
	expect((await page.goto(inbox))?.status()).toBe(404);
	await signIn(page, "fr", "Émile", "/fr/nouveautes");
	await page.getByRole("link", { name: "Brouillons des agents (1)" }).click();
	await expect(page.locator(".relations li").filter({ hasText: "Pocket Atlas" }).locator(".tag")).toHaveText("projet");
	await page.getByRole("link", { name: "Pocket Atlas" }).click();
	await expect(page.locator('a[href="https://github.com/atlas-team"]')).toBeVisible();
	const preview = page.url();
	const response = await page.reload();
	expect(response?.headers()["cache-control"]).toContain("no-store");
	await expect(page.locator(".draft-banner")).toContainText("Draft");
	await page.getByRole("link", { name: "Modifier", exact: true }).click();
	await expect(page.getByRole("checkbox", { name: "Cartes" })).toBeChecked();
	await expect(page.locator("#spaces")).toHaveValue("");
	await page.locator(".language-choice summary").click();
	await page.getByRole("contentinfo").getByRole("link", { name: "English", exact: true }).click();
	await page.locator("#ownerNetwork").selectOption("x");
	await page.locator("#ownerHandle").fill("@Atlas_Trails");
	await page.locator("#title").fill("Atlas Trails");
	await page.locator(".draft-extra summary").click();
	await page.locator("#body").fill("Maps for **walking**.");
	await page.getByRole("button", { name: "Save", exact: true }).click();
	const checkDescription = async () => {
		await expect(page.locator(".item-text > .lead")).toHaveText("Read maps offline.");
		await expect(page.locator(".item-text > .lead + p strong")).toHaveText("walking");
	};
	await checkDescription();
	await expect(page.locator(".facts")).toContainText("Maps");
	expect((await page.request.get("/en/atlas-trails.md")).status()).toBe(404);
	expect(await (await page.request.get("/en/search.md?q=Atlas")).text()).not.toContain("Atlas Trails");
	await page.getByRole("button", { name: "Remove Map", exact: true }).click();
	await page.fill("#tag-search", "Paris");
	await page.locator("#tag-search").press("Enter");
	await page.getByRole("button", { name: "Approve and publish" }).click();
	await expect(page).toHaveURL(/\/en\/atlas-trails/);
	await expect(page.locator(".facts .label")).toHaveText("Paris");
	await expect(page.locator(".draft-banner")).toHaveCount(0);
	await checkDescription();
	await expect(page.locator('a[href="https://x.com/atlas_trails"]')).toBeVisible();
	expect(await (await page.request.get("/en/atlas-trails.md")).text()).toContain("Atlas Trails");
	expect((await page.goto(preview))?.status()).toBe(404);
});

test("another account cannot open the inbox", async ({ page }) => {
	await signIn(page, "en", "Ruth", "/en/news");
	await expect(page.getByRole("link", { name: /Agent drafts/ })).toHaveCount(0);
	expect((await page.goto("/en/news/drafts"))?.status()).toBe(404);
});

test("only the superadmin can claim an unowned request", async ({ page }) => {
	const path = "/fr/registres-anciens-transcrits";
	const claim = page.getByRole("button", { name: "Devenir propriétaire" });
	await signIn(page, "fr", "Ruth", path);
	await expect(page).toHaveURL(new RegExp(path + "$"));
	await expect(claim).toHaveCount(0);
	await page.context().clearCookies();
	await signIn(page, "fr", "Émile", path);
	await claim.click();
	await expect(page.locator(".facts tr").filter({ hasText: "Propriétaire" })).toContainText("Émile");
});

test("declining requires a private explanation and closes the preview", async ({ page }) => {
	const inbox = "/fr/nouveautes/brouillons";
	await signIn(page, "fr", "Émile", inbox);
	await page.getByRole("link", { name: "Pocket Atlas" }).click();
	const preview = page.url();
	const reason = page.locator("#reason");
	await expect(reason).toBeHidden();
	await page.locator(".draft-reject summary").click();
	await expect(page.getByRole("button", { name: "Valider et publier" })).toBeHidden();
	await reason.fill("   ");
	await page.getByRole("button", { name: "Confirmer le refus" }).click();
	await expect(page.getByText(/indiquez un motif de refus/)).toBeVisible();
	await reason.fill("Déjà couvert par un projet similaire.");
	await page.getByRole("button", { name: "Confirmer le refus" }).click();
	await page.locator("#refusals summary").click();
	await expect(page.locator("#refusals")).toContainText("Déjà couvert par un projet similaire.");
	await expect(page.getByRole("link", { name: "Pocket Atlas" })).toHaveCount(0);
	expect((await page.goto(preview))?.status()).toBe(404);
	expect((await page.request.get("/fr/pocket-atlas.md")).status()).toBe(404);
});

test("a narrow screen keeps the draft open when inspecting a repository and its sources", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 760 });
	const hasNoOverflow = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
	await signIn(page, "fr", "Émile", "/fr/nouveautes/brouillons");
	await expect(page.locator(".draft-list")).toContainText("Read maps offline.");
	await hasNoOverflow();
	await page.getByRole("link", { name: "Pocket Atlas" }).click();
	await expect(page.locator('.facts a[href="https://github.com/atlas-team"]')).toHaveAttribute("target", "_blank");
	await page.getByRole("link", { name: "Modifier", exact: true }).click();
	const url = "https://github.com/atlas-team/atlas";
	await page.locator("#url").fill(url);
	await page.locator("#summary").fill("[Reference](https://example.org/map) and [Racines](/fr/racines).");
	await hasNoOverflow();
	await page.getByRole("button", { name: "Enregistrer" }).click();
	const repo = page.getByRole("link", { name: "atlas", exact: true });
	await expect(repo).toHaveAttribute("rel", /noopener/);
	await expect(page.getByRole("link", { name: "Reference" })).toHaveAttribute("target", "_blank");
	await expect(page.locator('.item-text a[href="/fr/racines"]')).not.toHaveAttribute("target", "_blank");
	await hasNoOverflow();
	await page.context().route(url, route => route.fulfill({ body: "Repository" }));
	const opened = page.waitForEvent("popup");
	await repo.click();
	const tab = await opened;
	await expect(tab).toHaveURL(url);
	expect(await tab.evaluate(() => window.opener)).toBeNull();
	await tab.close();
	await expect(page.locator(".draft-banner")).toBeVisible();
	await page.getByRole("button", { name: "Valider et publier" }).click();
	await expect(page.getByRole("link", { name: "Ouvrir le dépôt" })).toHaveAttribute("target", "_blank");
	await expect(page.locator('.facts a[href="https://github.com/atlas-team/atlas"]')).toHaveAttribute("target", "_blank");
});
