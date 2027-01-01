import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const path = "/en/transcribed-old-registers";

test("the most upvoted thread comes first, while its replies keep their publication order", async ({ page }) => {
	await signIn(page, "en", "Ruth", path);
	const roots = page.locator(".threads > li");
	const thread = page.locator("#message-m2");
	const rootUp = thread.locator(":scope > .message-foot .feedback button");
	const replies = thread.locator(".replies > li");
	await expect(roots.first()).toHaveId("message-m1");
	await page.locator("#reply-text").fill("My independent draft");
	for (const message of ["First response", "Second response"]) {
		await thread.getByRole("link", { name: "Reply", exact: true }).click();
		await page.locator("#reply-m2-text").fill(message);
		await page.getByRole("button", { name: "Post reply" }).click();
		await expect(replies.last()).toContainText(message);
	}
	await expect(page.locator("#reply-text")).toHaveValue("My independent draft");
	await expect(replies).toHaveCount(2);
	await expect(replies.locator(".reply-link")).toHaveCount(0);
	await expect(roots).toHaveCount(2);
	await replies.last().locator(".feedback button").click();
	await expect(replies.last().locator(".feedback button")).toHaveText("1");
	await expect(roots.first()).toHaveId("message-m1");
	await rootUp.click();
	await expect(roots.first()).toHaveId("message-m2");
	await expect(rootUp).toBeFocused();
	await expect(replies.first()).toContainText("First response");
	await page.reload();
	await expect(roots.first()).toHaveId("message-m2");
	await expect(replies.first()).toContainText("First response");
	await expect(replies.last().locator(".feedback button")).toHaveText("1");
	await page.setViewportSize({ width: 320, height: 760 });
	expect((await replies.first().boundingBox())!.x).toBeGreaterThan((await thread.boundingBox())!.x);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
	await rootUp.click();
	await expect(roots.first()).toHaveId("message-m1");
	await thread.locator(".reply-link").click();
	await page.locator("#reply-m2-text").fill("Do not publish this");
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(page.locator("#reply-m2")).toHaveCount(0);
	await expect(replies).toHaveCount(2);
	await expect(page.locator("#reply-text")).toHaveValue("My independent draft");
});

test("a guest returns to the right thread after signing in, even without scripts", async ({ browser }) => {
	const page = await browser.newPage({ javaScriptEnabled: false });
	await page.goto(path);
	await page.locator("#message-m1 .reply-link").click();
	await page.locator("#reply-m1-text").fill("Here is a **source**.");
	await page.getByRole("button", { name: "Post reply" }).click();
	await page.getByRole("button", { name: "Continue with Google" }).click();
	await page.getByRole("button", { name: "Continue as Ruth" }).click();
	await expect(page.locator("#reply-m1-text")).toHaveValue("Here is a **source**.");
	await expect(page.locator("#reply-text")).toHaveValue("");
	// A saved reply must neither block another thread nor fill it with the first draft.
	await page.locator("#message-m2 .reply-link").click();
	await expect(page.locator("#reply-m2-text")).toHaveValue("");
	await page.locator("#reply-m2").getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(page.locator("#reply-m1-text")).toHaveValue("Here is a **source**.");
	await expect(page.locator(".replies")).toHaveCount(0);
	await page.getByRole("button", { name: "Post reply" }).click();
	await expect(page.locator("#message-m1 .replies strong")).toHaveText("source");
	await page.locator("#message-m1 > .message-foot").getByText("delete", { exact: true }).click();
	await page.getByRole("button", { name: "Delete my message" }).click();
	await expect(page.getByText("Original comment unavailable")).toBeVisible();
	await expect(page.locator(".replies strong")).toHaveText("source");
	await page.close();
});

test("an open request uses its red link colour for the vote on the list and page", async ({ page }) => {
	await page.goto("/en/requests");
	const vote = page.locator(".feedback .request-up").first();
	await expect(vote).toHaveCSS("background-color", "rgb(185, 70, 70)");
	await page.goto(path);
	await expect(vote).toHaveCSS("background-color", "rgb(185, 70, 70)");
	await expect(page.locator(".threads .request-up")).toHaveCount(0);
});
