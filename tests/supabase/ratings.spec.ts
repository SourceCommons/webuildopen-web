import { expect, type Page, test } from "@playwright/test";
import { visit } from "../e2e/helpers";

test.describe.configure({ mode: "serial" });

const PROMPTS = "/we-rate-your-prompts";
let prompt = "";

/** From a page that sent a guest to sign in. */
async function choose(page: Page, name: string) {
	await page.getByRole("button", { name: "Continue with GitHub" }).click();
	await page.getByRole("link", { name }).click();
}
async function signIn(page: Page, name: string, next: string) {
	await visit(page, `en:/sign-in?next=${encodeURIComponent(next)}`);
	await choose(page, name);
	await expect(page).toHaveURL(new RegExp(`${next}$`));
}

test("a guest writes a prompt with files, which leave once it is published", async ({ page, browser }) => {
	await visit(page, `en:${PROMPTS}/new`);
	await page.getByLabel("Title").fill("Describe a level");
	await page.getByLabel("Your prompt").fill("Describe this level for the players.");
	await page.locator("input[type=file]").setInputFiles([
		{ name: "level é.png", mimeType: "image/png", buffer: Buffer.alloc(3_000_000, 7) },
		{ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Two doors, one key.") },
	]);
	await expect(page.locator(".file-status")).toContainText("Kept for 30 minutes in this browser");
	await page.getByRole("button", { name: "Publish", exact: true }).click();
	await choose(page, "Ruth");
	await expect(page.locator(".prompt-files .file-list li")).toHaveCount(2);
	await page.getByRole("button", { name: "Publish", exact: true }).click();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Describe a level");
	await expect(page.locator("#files ~ .file-list > li")).toHaveCount(2);
	await expect(page).toHaveURL(/#files$/);
	prompt = new URL(page.url()).pathname;
	const address = await page.getByRole("link", { name: "notes.txt" }).getAttribute("href") ?? "";
	const mine = await page.request.get(address);
	expect(await mine.text()).toBe("Two doors, one key.");
	expect(mine.headers()["content-disposition"]).toMatch(/^attachment/);

	// Private until their author shows them.
	const guest = await browser.newContext();
	expect((await guest.request.get(address)).status()).toBe(404);
	expect(await (await guest.request.get(prompt)).text()).not.toContain("notes.txt");

	// A file chosen while another one leaves waits for its turn, and nothing is sent twice.
	const input = page.locator("input[type=file]");
	await page.route("**/files", async (route) => {
		await new Promise((resolve) => { setTimeout(resolve, 400); });
		await route.continue();
	});
	await input.setInputFiles({ name: "one.txt", mimeType: "text/plain", buffer: Buffer.from("1") });
	await input.setInputFiles({ name: "two.txt", mimeType: "text/plain", buffer: Buffer.from("2") });
	await expect(page.locator(".file-status")).toContainText("limit reached, 3 files per prompt");
	await page.unroute("**/files");
	// Once the extra one is taken out, the page shows what was sent.
	await page.getByRole("button", { name: "Remove two.txt" }).click();
	await expect(page.locator("#files ~ .file-list").first().locator("> li")).toHaveCount(3);
	await page.getByRole("button", { name: "Remove one.txt" }).click();
	await expect(page.locator("#files ~ .file-list").first().locator("> li")).toHaveCount(2);

	// One too heavy is refused, with the choice of Pro. The form works without the script too.
	await input.setInputFiles({ name: "big.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(9_000_000, 1) });
	await expect(page.locator(".file-status")).toContainText("limit reached, 10 MB");
	await expect(page.locator(".file-status").getByRole("link")).toHaveAttribute("href", `${prompt}/edit?audience=experts`);

	await page.getByRole("link", { name: "Edit the prompt" }).click();
	await page.getByLabel("Show the files with the prompt").check();
	await page.getByRole("button", { name: "Save" }).click();
	await expect(page.getByText("Your files are visible with the prompt.")).toBeVisible();
	expect((await guest.request.get(address)).status()).toBe(200);
	await guest.close();

	await page.getByRole("button", { name: "Remove notes.txt" }).click();
	await expect(page.locator("#files ~ .file-list > li")).toHaveCount(1);
	expect((await page.request.get(address)).status()).toBe(404);
});

test("without the script, the form sends files too, and explains a refusal", async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	const page = await context.newPage();
	await signIn(page, "Ruth", prompt);
	const input = page.locator("input[type=file]");
	await input.setInputFiles({ name: "more.csv", mimeType: "text/csv", buffer: Buffer.from("a,b") });
	await page.getByRole("button", { name: "Add", exact: true }).click();
	await expect(page.locator("#files ~ .file-list > li")).toHaveCount(2);
	await input.setInputFiles({ name: "run.exe", mimeType: "application/octet-stream", buffer: Buffer.from("a") });
	await page.getByRole("button", { name: "Add", exact: true }).click();
	await expect(page.locator("main")).toContainText("choose an image, a PDF");
	await context.close();
});

test("someone else rates it in French, and its author reads it in English", async ({ page }) => {
	await signIn(page, "Émile", prompt);
	await page.getByRole("radio", { name: "4 out of 5" }).check({ force: true });
	await page.getByLabel("Your comment").fill("Il faut dire pour quel âge ce niveau est fait.");
	await page.getByRole("button", { name: "Publish", exact: true }).click();
	await expect(page.getByText("Your review is saved.")).toBeVisible();
	await expect(page.locator(".messages")).toContainText("(en)");
	await expect(page.locator(".rating-average")).toHaveText("4.0");
	await page.context().clearCookies();
	await signIn(page, "Ruth", "/news");
	await page.getByRole("link", { name: /Émile reviewed Describe a level|reviewed Describe a level/ }).click();
	await expect(page.locator(".messages")).toContainText("(en)");
});

test("a prompt for experts stays private, and superadmins only see who is waiting", async ({ page }) => {
	await visit(page, `en:${PROMPTS}/new?audience=experts`);
	await page.getByLabel("Title").fill("Secret boss");
	await page.getByLabel("Your prompt").fill("Design a boss that learns from the player.");
	await page.getByRole("button", { name: "Join the waiting list" }).click();
	await choose(page, "Ruth");
	await expect(page.getByText("This prompt is private.")).toBeVisible();
	const secret = new URL(page.url()).pathname;
	await page.context().clearCookies();
	await signIn(page, "Camille", secret).catch(() => null);
	expect((await page.goto(secret))?.status()).toBe(404);
	await page.goto("/sign-in?tab=pro");
	await expect(page.locator(".account-list")).toContainText("ruth@example.org");
	await expect(page.locator(".account-list")).toContainText("1 private prompt");
	await expect(page.locator(".account-list")).not.toContainText("Secret boss");
});

test("a prompt leaves with its files", async ({ page }) => {
	await signIn(page, "Ruth", `${prompt}/edit`);
	await page.getByLabel(/Yes, I want to delete/).check();
	await page.getByRole("button", { name: "Delete this prompt" }).click();
	await expect(page.getByText("The prompt is deleted.")).toBeVisible();
	expect((await page.goto(prompt))?.status()).toBe(404);
});
