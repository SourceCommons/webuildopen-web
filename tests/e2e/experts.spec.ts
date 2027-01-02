import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signIn, visit } from "./helpers";

const build = "/shared-map-of-parishes";
const experts = build + "/experts/";
async function signOut(page: Page) {
	await page.goto("/sign-in");
	await page.locator("button[value=logout]").click();
}

test("an opinion travels from a visitor through review to its own public page", async ({ page }) => {
	await visit(page, "fr:" + build);
	await expect(page.locator('.facts td a[href="#experts"]')).toHaveText("0");
	await page.locator('.facts th a[href="#experts"]').click();
	await page.getByRole("link", { name:"Proposer mon expertise" }).click();
	await page.locator(".expert-question textarea").fill("Il faut garder les noms originaux.");
	await page.locator("input[name=name]").fill("Atlas");
	await page.locator("input[name=proof]").fill("https://example.org/atlas");
	await page.locator(".questionnaire button").click();
	await page.locator('button[value="google"]').click();
	await page.locator('button[value="ruth"]').click();
	await expect(page.locator(".expert-question textarea")).toHaveValue("Il faut garder les noms originaux.");
	await page.locator(".questionnaire button").click();
	await expect(page.locator(".flash")).toContainText("attend la validation");
	await expect(page.locator(".opinion")).toHaveCount(0);
	expect((await page.request.get(experts + "review")).status()).toBe(403);
	await signOut(page);
	await signIn(page, "fr", "Émile", experts + "review");
	await expect(page.locator(".opinion")).toContainText("Atlas");
	await page.locator('button[value="published"]').click();
	await signOut(page);
	await visit(page, "en:" + build);
	await expect(page.locator(".opinion")).toContainText("noms originaux");
	await page.getByRole("link", { name:/Read opinion/ }).click();
	await expect(page.locator("h1")).toContainText("Atlas");
	await expect(page.locator(".expert-answers")).toContainText("noms originaux");
});

test("invite by either provider and choose where answers and counts appear", async ({ page }) => {
	await signIn(page, "fr", "Émile", experts + "questionnaire");
	await page.locator("textarea[name=criteria]").fill("Cartographes");
	await page.locator("input[value=target]").check();
	await page.locator(".invitee select").selectOption("email");
	await expect(page.locator(".invitee input")).toHaveAttribute("placeholder", "Courriel");
	await page.locator(".invitee input").fill("other@example.org");
	await page.locator("button[value=invite]").click();
	await page.locator(".invitee select").last().selectOption("github");
	await expect(page.locator(".invitee input").last()).toHaveAttribute("placeholder", "@pseudo");
	await page.locator(".invitee input").last().fill("@ruth");
	await page.locator("input[name=label0]").fill("Quel territoire ?");
	await page.locator("button[value=append]").click();
	await page.locator("input[name=label1]").fill("Priorité");
	await page.locator("select[name=kind1]").selectOption("scale");
	await page.locator("textarea[name=options1]").fill("Faible\nForte");
	await page.locator("input[name=stats1]").check();
	await page.locator("button[value=save]").click();
	await expect(page.locator(".flash")).toBeVisible();
	await visit(page, "fr:" + experts + "write");
	await expect(page.locator(".questionnaire")).toHaveCount(0);
	await signOut(page);
	await signIn(page, "fr", "Ruth", experts + "write");
	await page.locator(".expert-question textarea").fill("Les îles");
	await page.locator(".scale label").nth(8).click();
	await page.locator(".questionnaire button").click();
	await expect(page.locator(".opinion")).toContainText("Les îles");
	await expect(page.locator(".opinion")).not.toContainText("Priorité");
	await page.locator(".opinion > a").click();
	await expect(page.locator(".expert-answers")).toContainText("8 / 10");
	expect((await page.request.get(experts + "results")).status()).toBe(404);
	await signOut(page);
	await signIn(page, "fr", "Émile", experts + "stats");
	await page.locator("input[name=publish]").check();
	await page.locator(".expert-publish button").click();
	await signOut(page);
	await visit(page, "en:" + experts + "results");
	await expect(page.locator(".expert-bin").nth(8).locator("b")).toHaveText("1");
});

test("account administration and private messages stay behind the role check", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/sign-in");
	await page.getByRole("link", { name: "Super admin" }).click();
	await expect(page.locator(".account-list li")).toHaveCount(3);
	await page.locator(".account-list li").filter({ hasText: "ruth@example.org" }).getByText("Message privé").click();
	await expect(page).toHaveURL(/messages\?with=ruth/);
	await signOut(page);
	await signIn(page, "fr", "Ruth", "/sign-in");
	await expect(page.getByText("Super admin")).toHaveCount(0);
	expect((await page.request.get("/sign-in?tab=admin")).status()).toBe(403);
});

test("expert forms fit small screens and have accessible controls", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 740 });
	await signIn(page, "fr", "Émile", experts + "questionnaire");
	for (const route of ["questionnaire","write","review","stats"]) {
		await page.goto(experts + route);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
		expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
	}
});

test("an open invitation reaches a site profile once and alerts the build manager", async ({page}) => {
	await signIn(page,"fr","Émile",experts + "questionnaire");
	await page.locator(".invitee input").fill("@ruth");
	await page.locator("textarea[name=criteria]").fill("Cartographes du monde");
	await page.locator("button[value=save]").click();
	await expect(page.locator(".flash")).toBeVisible();
	await page.locator("button[value=save]").click();
	await signOut(page);
	await signIn(page,"fr","Ruth",build);
	await expect(page.locator(".expert-section")).not.toContainText("Cartographes du monde");
	await expect(page.locator("[data-mail] b")).toHaveText("1");
	await page.goto("/news/messages?with=emile");
	await expect(page.locator(".private-thread")).toContainText("je vous invite");
	await page.locator(".private-thread").getByRole("link", {name:"Proposer mon expertise"}).click();
	await expect(page).toHaveURL(/\/experts\/write\?lang=fr$/);
	await expect(page.locator(".expert-criteria")).toContainText("Cartographes du monde");
	await page.locator(".expert-question textarea").fill("Mon avis invité");
	await page.locator(".questionnaire button").click();
	await expect(page.locator(".opinion")).toContainText("Mon avis invité");
	await signOut(page);
	await signIn(page,"fr","Émile","/news");
	await page.getByRole("link",{name:/a proposé son expertise/}).click();
	await expect(page.locator(".expert-answers")).toContainText("Mon avis invité");
});

test("preview and publish a bilingual branching questionnaire with personal options", async ({ page }) => {
	await page.setViewportSize({width:375,height:812});
	await signIn(page,"fr","Émile",experts+"questionnaire");
	await page.locator("textarea[name=criteria]").fill("Cartographes du monde");
	await page.locator("select[name=language]").selectOption("fr");
	await page.locator("input[name=label0]").fill("Quels documents utilisez-vous ?");
	await page.locator("input[name=hint0]").fill("Plusieurs réponses possibles.");
	await page.locator("select[name=kind0]").selectOption("multiple");
	await page.locator(".choice-rows input").first().fill("Cartes");
	await page.locator(".choice-rows input").last().fill("Registres");
	await page.locator("input[name=other0]").check();
	await page.locator("button[value=append]").click();
	await page.locator("input[name=label1]").fill("Pourquoi ?");
	await page.locator('button[value="rule:1"]').click();
	await page.locator("select[name=op1]").selectOption("other");
	await page.locator('button[value="preview:en"]').click();
	const preview = page.locator("#preview");
	await expect(preview).toContainText("Which documents do you use?");
	await expect(preview).toContainText("Cartographers worldwide");
	await expect(preview.getByText("Why?")).toBeHidden();
	await preview.getByLabel("Other",{exact:true}).check();
	await expect(preview.getByText("Why?")).toBeVisible();
	expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
	await page.locator("button[value=save]").click();
	await expect(page.locator(".flash")).toBeVisible();
	await signOut(page);
	await signIn(page,"en","Ruth",experts+"write");
	await page.getByLabel("Maps",{exact:true}).check();
	await page.locator(".write-in textarea").fill("Photographs");
	await expect(page.locator(".expert-question").last()).toBeVisible();
	await page.locator(".expert-question").last().locator("textarea").fill("I compare the sources.");
	await page.getByLabel("Other",{exact:true}).uncheck();
	await expect(page.locator(".expert-question").last()).toBeHidden();
	await page.getByLabel("Other",{exact:true}).check();
	await page.locator(".questionnaire button.primary").click();
	await expect(page.locator(".flash")).toBeVisible();
	await signOut(page);
	await signIn(page,"fr","Émile",experts+"review");
	await expect(page.locator(".expert-answers")).toContainText("Cartes, Photographies");
	await expect(page.locator(".expert-answers .translation").last()).toHaveText("Je compare les sources.");
	await page.locator('button[value="published"]').click();
	await visit(page,"en:"+build);
	await expect(page.locator(".opinion .translation").first()).toHaveText("Which documents do you use?");
	await expect(page.locator(".opinion")).toContainText("Photographs");
	await page.goto(experts+"stats");
	await expect(page.locator(".expert-bin").last()).toContainText("Other");
	await expect(page.locator(".expert-bin").last().locator("b")).toHaveText("1");
	await expect(page.locator(".expert-chart")).not.toContainText("Photographs");
});

test.describe("server-rendered branching", () => {
	test.use({javaScriptEnabled:false});
	test("edit and follow a conditional question without scripts", async ({ page }) => {
		await signIn(page,"fr","Émile",experts+"questionnaire");
		await page.locator("input[name=label0]").fill("Une précision ?");
		await page.locator("select[name=kind0]").selectOption("single");
		await page.locator("textarea[name=options0]").fill("Oui\nNon");
		await page.locator("button[value=append]").click();
		await page.locator("input[name=label1]").fill("Pourquoi ?");
		await page.locator('button[value="rule:1"]').click();
		await page.locator("button[value=save]").click();
		await expect(page.locator(".flash")).toBeVisible();
		await page.goto(experts+"write");
		const follow = page.locator(".expert-question").last();
		await expect(follow).toBeHidden();
		await page.getByLabel("Oui",{exact:true}).check();
		await page.locator("button[value=refresh]").click();
		await expect(follow).toBeVisible();
		await expect(page.getByLabel("Oui",{exact:true})).toBeChecked();
		await page.getByLabel("Non",{exact:true}).check();
		await page.locator("button[value=refresh]").click();
		await expect(follow).toBeHidden();
	});
});
