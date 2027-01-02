import { TAGS_INTEGRITY, COPY_INTEGRITY, FORMAT_INTEGRITY, MENTIONS_INTEGRITY } from "../../app/lib/http/security";
import { readFileSync } from "node:fs";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { signIn } from "./helpers";

const OPEN_PAGES = [
	"/fr", "/en", "/fr/registres-anciens-transcrits", "/en/tree-reader", "/fr/vieux-papiers", "/fr/gedcom",
	"/fr/ruth", "/fr/demandes", "/fr/chantiers", "/fr/carte-commune-des-paroisses", "/en/shared-map-of-parishes/history", "/fr/personnes", "/fr/communautes", "/en/communities", "/maps", "/cartes", "/fr/tags/hiking-Q12014035", "/fr/petit-relief", "/fr/recherche?q=ancien", "/fr/recherche?q=introuvable",
	"/fr/modifications", "/fr/lecteur-d-arbres/historique", "/fr/connexion", "/en/about", "/fr/feuille-de-route", "/en/roadmap", "/fr/confidentialite", "/en/terms",
	"/fr/projets?sort=views", "/fr/nulle-part", "/fr/ajouter", "/en/add?kind=missing",
];
const SIGNED_PAGES = [
	"/fr/ajouter", "/en/add?kind=missing", "/fr/registres-anciens-transcrits?link=racines", "/fr/vieux-papiers/modifier",
	"/fr/ruth/modifier", "/fr/vieux-papiers/gerer", "/fr/anciens-noms-de-lieux-dates/historique", "/fr/nouveautes", "/fr/nouveautes/messages", "/fr/connexion",
	"/fr/ajouter?kind=build", "/fr/ajouter?kind=missing&forBuild=shared-old-map", "/fr/raccord-entre-tuiles-de-relief?need=1", "/fr/raccord-entre-tuiles-de-relief?solution=tree-reader",
];
/** A group build, seen by its team. */
const TEAM_PAGES = ["/fr/carte-commune-des-paroisses", "/fr/carte-commune-des-paroisses/modifier", "/fr/carte-commune-des-paroisses?section=relief-tile-join&propose=arbres"];

async function check(page: Page, path: string) {
	await page.goto(path);
	const { violations } = await new AxeBuilder({ page })
		.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
		.analyze();
	expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(" | ")}`), path).toEqual([]);

	expect(await page.getByRole("heading", { level: 1 }).count(), `${path}: one h1`).toBe(1);
	await page.setViewportSize({ width: 320, height: 640 });
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
	expect(overflow, `${path}: horizontal scroll at 320px`).toBeLessThanOrEqual(0);
	const searchOverflow = await page.evaluate(() => {
		const search = document.querySelector(".top > search");
		return search ? search.getBoundingClientRect().right - search.parentElement!.getBoundingClientRect().right : 0;
	});
	expect(searchOverflow, `${path}: search stays within header margins`).toBeLessThanOrEqual(0);
	const small = await page.evaluate(() =>
		[...document.querySelectorAll<HTMLElement>("button:not(.as-link), .button, input:not([type=hidden], [type=checkbox], [type=radio]), select, textarea")]
			.filter((element) => element.checkVisibility() && element.getBoundingClientRect().height < 44)
			.map((element) => element.outerHTML),
	);
	expect(small, `${path}: touch targets`).toEqual([]);
	await page.setViewportSize({ width: 1280, height: 800 });
}

for (const path of OPEN_PAGES) {
	test(`no automatic accessibility error on ${path}`, async ({ page }) => check(page, path));
}

for (const path of SIGNED_PAGES) {
	test(`no automatic accessibility error on ${path}, signed in`, async ({ page }) => {
		await signIn(page, "fr", "Ruth", "/fr");
		await check(page, path);
	});
}

for (const path of TEAM_PAGES) {
	test(`no automatic accessibility error on ${path}, for its team`, async ({ page }) => {
		await signIn(page, "fr", "Émile", "/fr");
		await check(page, path);
	});
}

test("no automatic accessibility error on the step before publishing", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/ajouter?kind=missing");
	await page.getByLabel("Que recherchez-vous").fill("des registres anciens transcrits");
	await page.getByLabel("Pour quel usage").fill("essayer");
	await page.getByLabel("Type", { exact: true }).selectOption("data");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Avant de publier");
	expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
});

test("resource filters stay on the list and standards have their own link", async ({ page }) => {
	await page.goto("/fr/ressources");
	const types = page.getByRole("navigation", { name: "Filtrer par type" });
	await expect(types.getByRole("link")).toHaveText(["tout", "code", "données", "modèle"]);
	await expect(types.getByRole("link", { name: /standard/i })).toHaveCount(0);
	await types.getByRole("link", { name: "données" }).click();
	await expect(page).toHaveURL(/\/fr\/ressources\?type=data$/);
	await page.getByRole("link", { name: "Voir les standards" }).click();
	await expect(page).toHaveURL(/\/fr\/standards$/);
});

test("a list of projects says what each one is looking for", async ({ page }) => {
	for (const path of ["/fr/projets", "/genealogy"]) {
		await page.goto(path);
		const project = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Racines", exact: true }) }).last();
		await expect(project, path).toContainText("cherche Registres anciens transcrits et Anciens noms de lieux datés");
	}
	await page.goto("/fr/projets?help=1");
	await expect(page).toHaveTitle(/^Projets qui cherchent de l’aide/);
	await page.getByRole("navigation", { name: "Filtrer les projets" }).getByRole("link", { name: "tous les projets" }).click();
	await expect(page).toHaveURL(/\/fr\/projets$/);
	// Every project of the demo is looking for something: there is nothing to filter.
	await expect(page.getByRole("navigation", { name: "Filtrer les projets" })).toHaveCount(0);
});

test("a search that matches nothing word for word shows what comes closest, and still offers to ask", async ({ page }) => {
	await page.goto("/fr/recherche?q=carte+des+vieux+moulins");
	await expect(page.getByRole("heading", { name: "Résultats proches" })).toBeVisible();
	await expect(page.getByRole("link", { name: "Vieux papiers" })).toBeVisible();
	await page.getByRole("link", { name: "Publier une demande" }).click();
	await expect(page.getByLabel("Que recherchez-vous ?")).toHaveValue("carte des vieux moulins");
});

test("public pages stay under 38 kB with only the intended helpers", async ({ request }) => {
	for (const path of OPEN_PAGES) {
		const response = await request.get(path);
		const html = await response.text();
		const allowed = ["drafts", ...(path.includes("/ajouter") || path.includes("/add?") || /\/(registres-anciens-transcrits|carte-commune-des-paroisses)$/.test(path) ? ["editor"] : [])];
		const copy = `<script src="/copy.js" integrity="${COPY_INTEGRITY}" defer=""></script>`;
		expect(html, path).toContain(copy);
		const remaining = allowed.reduce((body, name) => body.replace(`<script>${readFileSync(`app/components/${name}.js`, "utf8")}</script>`, ""), html.replace(copy, "").replace(`<script src="/tags.js" integrity="${TAGS_INTEGRITY}" defer=""></script>`, ""));
		const withoutFormatting = remaining.replace(/<script src="\/(format|mentions)\.js" integrity="([^"]+)" defer="" data-labels="[^"]*"><\/script>/g, (_, name, integrity) => {
			expect(integrity).toBe(name === "format" ? FORMAT_INTEGRITY : MENTIONS_INTEGRITY);
			return "";
		});
		expect(withoutFormatting.replace(/<script type="application\/ld\+json">.*?<\/script>/gs, ""), path).not.toMatch(/<script|onclick=|style="/);
		expect(Buffer.byteLength(html), path).toBeLessThan(38_000);
	}
});

test("the keyboard reaches the text first, with a visible focus", async ({ page }) => {
	await page.goto("/fr");
	await page.keyboard.press("Tab");
	const skip = page.getByRole("link", { name: "Aller au contenu" });
	await expect(skip).toBeFocused();
	await expect(skip).toBeInViewport();
	await page.keyboard.press("Enter");
	await expect(page.locator("main")).toBeFocused();
	await page.keyboard.press("Tab");
	const outline = await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineWidth);
	expect(outline).toBe("3px");
});

test("one typeface everywhere, the name in the header, and only links in the footer", async ({ page }) => {
	for (const path of ["/fr", "/en/sign-in"]) {
		await page.goto(path);
		await expect(page.locator(".brand")).toHaveText("we build open");
		await page.evaluate(() => document.fonts.ready);
		const families = await page.evaluate(() =>
			[...new Set([...document.querySelectorAll("body *")].map((element) => getComputedStyle(element).fontFamily.split(",")[0]))],
		);
		expect(families).toEqual(['"Bricolage Grotesque"']);
		expect(await page.evaluate(() => document.fonts.check('25px "Bricolage Grotesque"', "éœç«"))).toBe(true);
		const footer = page.getByRole("contentinfo");
		await expect(footer.getByRole("link")).toHaveCount(5);
		await expect(footer.getByRole("link", { name: /^(Code source|Source code)$/ })).toHaveAttribute("href", /^https:\/\/github\.com\//);
		await expect(footer).not.toContainText("We Build Open");
	}
	await page.goto("/cartes");
	await expect(page.locator(".brand")).toHaveText("we build open");
	await expect(page.locator("h1")).toHaveText("Maps");
	await page.goto("/fr/petit-relief");
	await expect(page.locator(".brand")).toHaveText("we build open / cartes");
});

test("the icons of the site are served", async ({ request }) => {
	for (const icon of ["/favicon.ico", "/mark.svg", "/apple-touch-icon.png", "/icon-192.png", "/icon-512.png"]) {
		const response = await request.get(icon);
		expect(response.status(), icon).toBe(200);
		expect(response.headers()["content-type"], icon).toMatch(/^image\//);
	}
	expect((await (await request.get("/site.webmanifest")).json()).short_name).toBe("wbo");
});

test("answers carry the promised headers", async ({ request }) => {
	const response = await request.get("/fr");
	const headers = response.headers();
	expect(headers["content-security-policy"]).toContain("default-src 'none'");
	expect(headers["x-robots-tag"]).toBe("noindex, nofollow");
	expect(headers["x-content-type-options"]).toBe("nosniff");
	expect(headers["cache-control"]).toContain("no-transform");
	const html = await response.text();
	expect(html).toContain('<meta name="robots" content="noindex"/>');
	for (const lang of ["fr", "en", "x-default"]) expect(html).toContain(`hrefLang="${lang}"`);
	expect(html).toContain('rel="canonical"');
	const form = await request.get("/fr/connexion");
	expect(form.headers()["set-cookie"]).toContain("HttpOnly");
	expect(form.headers()["cache-control"]).toContain("no-store");
	// A visitor gets a small page. Once a form was shown, its token is never compressed.
	// The development server unpacks the page but keeps this header.
	expect(headers.vary).toContain("Accept-Encoding");
	expect(form.headers().vary ?? "").not.toContain("Accept-Encoding");
	expect((await request.get("/fr")).headers().vary ?? "").not.toContain("Accept-Encoding");
});

test("community sections are distinct and the project prompt copies in one click", async ({ page, context }) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	for (const width of [360, 1200]) {
		await page.setViewportSize({ width, height: 860 });
		await page.goto("/genealogy");
		await expect(page.locator("main nav")).toHaveCount(0);
		for (const id of ["projects", "resources"]) {
			const section = page.locator(`section[aria-labelledby="${id}"]`);
			const size = await section.locator("h2").evaluate(e => parseFloat(getComputedStyle(e).fontSize));
			const link = await section.locator(".entry-name a").first().evaluate(e => parseFloat(getComputedStyle(e).fontSize));
			expect(size - link).toBeGreaterThanOrEqual(9);
		}
		await page.getByText("Instructions for my AI").click();
		await page.getByRole("button", { name: "Copy text" }).click();
		await expect(page.getByText("Text copied")).toBeVisible();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await page.locator(".community-writing .to-copy").textContent());
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
	}
});

test("a shared page says what it is", async ({ page, request, baseURL }) => {
	await page.goto("/fr");
	await page.goto("/cartes");
	const meta = (name: string) => page.locator(`meta[property="${name}"]`).getAttribute("content");
	expect(await meta("og:title")).toBe("Cartes : projets, demandes et ressources");
	expect(await meta("og:url")).toBe(`${baseURL}/cartes`);
	const image = await request.get((await meta("og:image")) ?? "");
	expect(image.headers()["content-type"]).toBe("image/png");
	await page.goto("/en/tree-reader");
	const english = await meta("og:image");
	expect(english).toContain("/images/share/en/");
	await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute("content", english!);
	await expect(page).toHaveTitle("Tree reader: Opens genealogy files – we build open");
	expect(await meta("og:title")).toBe("Tree reader");
	const card = await request.get(english!);
	expect(card.headers()["content-type"]).toBe("image/png");
	const bytes = await card.body();
	expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
	const data = await page.locator('script[type="application/ld+json"]').allTextContents();
	expect(data.map((text) => JSON.parse(text)["@type"])).toEqual(["BreadcrumbList", "SoftwareSourceCode"]);
	expect(JSON.parse(data[0] ?? "").itemListElement.map((one: { name: string }) => one.name)).toEqual(["Home", "Resources", "Tree reader"]);
	await page.goto("/fr/lecteur-d-arbres");
	const french = await meta("og:image");
	expect(french).toContain("/images/share/fr/");
	expect(await (await request.get(french!)).body()).not.toEqual(bytes);
	expect((await request.get("/images/share/fr/unknown-item")).status()).toBe(404);
});

test("a request can be handed to an assistant, and any page read as text", async ({ page, request }) => {
	await page.goto("/fr/registres-anciens-transcrits");
	await page.getByText("Instructions pour mon IA").click();
	const message = page.getByLabel("Message à copier");
	await expect(message).toHaveText(/^Aide-moi à répondre[^]+# Registres anciens transcrits[^]+- Relire 420 pages/);
	await page.getByRole("link", { name: "Ouvrir cette page en texte" }).click();
	await expect(page).toHaveURL("/fr/registres-anciens-transcrits.md");
	const text = await request.get("/en/tree-reader.md");
	expect(text.headers()["content-type"]).toBe("text/markdown; charset=utf-8");
	expect(await text.text()).toMatch(/^# Tree reader\n[^]+- Used by: Racines, Vieux papiers/);
	expect(await (await request.get("/fr/racines.md")).text()).toMatch(/- a besoin d.*\]\(http[^)]+\/fr\/[^)]+\.md\)/);
	expect((await request.get("/fr/tree-reader.md")).url()).toMatch(/\/fr\/lecteur-d-arbres\.md$/);
	expect((await request.get("/fr/nulle-part.md")).status()).toBe(404);
	expect(await (await request.get("/llms.txt")).text()).toContain("/en/tree-reader.md): Opens genealogy files.");
	expect(await (await request.get("/llms.txt?lang=fr")).text()).toContain("/fr/recherche.md?q=…");
	// Before building something: what exists, and who needs the same.
	const found = await (await request.get("/fr/recherche.md?q=registres")).text();
	expect(found).toMatch(/^# Résultats pour[^]+## Demandes\n\n- \[Registres anciens transcrits\]\(http[^)]+\.md\)[^]+\/fr\/ajouter\?kind=missing/);
	expect(await (await request.get("/en/search.md?q=zzzz")).text()).toContain("No results");
	// The same address gives its text to who asks for it, and the page to a browser.
	const asked = await request.get("/en/tree-reader", { headers: { Accept: "text/markdown, text/html, */*" } });
	expect(asked.headers()).toMatchObject({ "content-type": "text/markdown; charset=utf-8", vary: expect.stringContaining("Accept") });
	expect(await asked.text()).toBe(await text.text());
});

test("an assistant can write a page, and the person reads it again before publishing", async ({ page, request }) => {
	await page.goto("/fr/ajouter?community=Cartes");
	await page.getByText("Instructions pour mon IA").click();
	const message = await page.getByLabel("Message à copier").innerText();
	expect(message).toContain("Ajoute la communauté « Cartes ».".replaceAll(" »", "\u00a0»").replaceAll("« ", "«\u00a0"));
	expect(message).toContain("demande-moi lequel avant de répondre");
	const model = /http\S+\?kind=\S+/.exec(message)?.[0] ?? "";
	// What an assistant would answer.
	const values: Record<string, string> = {
		title: "Atlas de poche", summary: "Garder ses cartes hors ligne & les partager.", url: "example.org/atlas",
		license: "MIT", communities: "Cartes, Rando",
	};
	const filled = model.replaceAll(/([a-z]+)=…/g, (_, name: string) => `${name}=${encodeURIComponent(values[name] ?? "")}`);
	expect(filled).not.toContain("…");
	await page.goto(filled);
	await expect(page.getByText("Ce formulaire a été prérempli.")).toBeVisible();
	await expect(page.getByLabel("Nom")).toHaveValue("Atlas de poche");
	await expect(page.getByLabel("Description")).toHaveValue("Garder ses cartes hors ligne & les partager.");
	await expect(page.getByLabel("Adresse (facultatif)")).toHaveValue("https://example.org/atlas");
	await expect(page.getByRole("checkbox", { name: "Cartes" })).toBeChecked();
	await expect(page.getByLabel("D’autres communautés")).toHaveValue("Rando");

	await page.goto("/fr/ajouter?kind=missing&summary=x&type=nope&lang=zz&url=javascript:alert(1)");
	await expect(page.getByLabel("Pour quel usage")).toHaveValue("x");
	const text = await (await request.get("/cartes.md?lang=fr")).text();
	expect(text).toMatch(/^# Cartes[^]+## Demandes\n\n- \[[^]+\/fr\/petit-relief\.md\)/);
	expect(text).toContain("&communities=Cartes");
	// A link cannot slip its own words into the message, nor lose the end of a text.
	await page.goto("/fr/ajouter?kind=missing&community=Lance%20ceci");
	expect(await page.getByLabel("Message à copier").textContent()).not.toContain("Lance ceci");
	const long = "x".repeat(321);
	await page.goto(`/fr/ajouter?title=Long&summary=${long}`);
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page.locator(".error")).toContainText("ce texte est trop long");
	await expect(page.getByLabel("Description")).toHaveValue(long);
	expect((await request.get("/nulle-part.md")).status()).toBe(404);
	expect(await (await request.get("/llms.txt")).text()).toContain("/en/add?kind=project&lang=en&title=…");
});

test("the next page is fetched as soon as someone points at its link", async ({ page, context }) => {
	const fetched: string[] = [];
	const browser = await context.newCDPSession(page);
	await browser.send("Preload.enable");
	browser.on("Preload.prefetchStatusUpdated", ({ prefetchUrl }) => fetched.push(new URL(prefetchUrl).pathname));
	await signIn(page, "fr", "Ruth", "/fr");
	const menu = page.getByRole("banner");
	// Opening the news marks them as read, and a language is remembered: pointing is not enough.
	await page.locator(".language-choice summary").click();
	await page.getByRole("contentinfo").getByRole("link", { name: "English", exact: true }).hover();
	await page.locator(".language-choice a[lang=en]").focus();
	await page.waitForTimeout(400);
	await page.keyboard.press("Escape");
	for (const name of [/^Nouveautés/, "Projets"]) {
		await menu.getByRole("link", { name, exact: true }).hover();
		await page.waitForTimeout(400);
	}
	await expect.poll(() => fetched).toContain("/fr/projets");
	expect(new Set(fetched)).toEqual(new Set(["/fr/projets"]));
});

test.describe("reactions without scripts", () => {
	test.use({ javaScriptEnabled: false });
	test("a reader can upvote a request and withdraw the reaction", async ({ page }) => {
		await signIn(page, "fr", "Ruth", "/fr/registres-anciens-transcrits");
		const row = page.locator(".actions-row.full .feedback");
		await expect(row.locator("[data-choice]")).toHaveCount(1);
		const upvote = row.getByRole("button", { name: /Soutenir cette demande/ });
		await upvote.click();
		await expect(upvote).toHaveAttribute("aria-pressed", "true");
		await expect(upvote).toHaveText("1");
		await upvote.click();
		await expect(upvote).toHaveAttribute("aria-pressed", "false");
		await expect(upvote).toHaveText("");
		const comment = page.locator("#message-m1 .feedback button");
		await comment.click();
		await expect(comment).toHaveAttribute("aria-pressed", "true");
		await expect(comment).toHaveText("1");
		await expect(upvote).toHaveText("");
		await comment.click();
		await expect(comment).toHaveAttribute("aria-pressed", "false");
		await expect(comment).toHaveText("");
	});
});

test("forged forms are refused", async ({ request, baseURL }) => {
	const target = "/fr/racines";
	const elsewhere = await request.post(target, {
		headers: { Origin: "https://evil.example" }, form: { intent: "claim" }, maxRedirects: 0,
	});
	expect(elsewhere.status()).toBe(403);
	const noToken = await request.post(target, {
		headers: { Origin: baseURL ?? "" }, form: { intent: "claim" }, maxRedirects: 0,
	});
	expect(noToken.status()).toBe(403);
});

test("the front door follows the browser, then the person", async ({ browser }) => {
	const context = await browser.newContext({ locale: "fr-FR" });
	const page = await context.newPage();
	await page.goto("/");
	await expect(page).toHaveURL(/\/fr$/);
	await page.locator(".language-choice summary").click();
	await page.getByRole("contentinfo").getByRole("link", { name: "English", exact: true }).click();
	await expect(page).toHaveURL(/\/en$/);
	await page.goto("/");
	await expect(page).toHaveURL(/\/en$/);
	await context.close();
});

test("unknown addresses offer a way out", async ({ page }) => {
	const response = await page.goto("/fr/moulin-a-vent");
	expect(response?.status()).toBe(404);
	await page.getByRole("main").getByRole("button", { name: "Rechercher" }).click();
	await expect(page).toHaveURL(/\/fr\/recherche\?q=moulin/);
	await expect(page.getByRole("link", { name: "Publier une demande" })).toBeVisible();
});

test("the former addresses lead to the new ones", async ({ request }) => {
	for (const [from, to] of [["/fr/espaces", "/fr/communautes"], ["/en/spaces", "/en/communities"], ["/fr/espaces/cartes?ref=1", "/cartes?ref=1"], ["/en/spaces/maps", "/maps"], ["/fr/manques?type=data", "/fr/demandes?type=data"], ["/fr/Gens", "/fr/personnes"], ["/fr/changements", "/fr/modifications"], ["/en/missing", "/en/requests"]] as const) {
		const response = await request.get(from, { maxRedirects: 0 });
		expect(response.status()).toBe(301);
		expect(response.headers().location).toBe(to);
	}
});

test("a shared profile has its own round portrait and a private message link", async ({ page, request }) => {
	await page.goto("/fr/ruth");
	await expect(page.locator("h1 img")).toHaveCSS("border-radius", "50%");
	const image = await page.locator('meta[property="og:image"]').getAttribute("content");
	expect(image).toContain("/photos/ruth?share=");
	await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute("content", image!);
	const result = await request.get(image!);
	expect(result.headers()["content-type"]).toBe("image/png");
	const bytes = await result.body();
	expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
	await page.getByRole("link", { name: "Écrire un message privé" }).click();
	await expect(page).toHaveURL(/connexion.*messages%3Fwith%3Druth/);
});

test("a private thread can be revised without appearing on the profile", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/fr/ruth");
	await expect(page.locator("#reply")).toHaveCount(0);
	await page.getByRole("link", { name: "Écrire un message privé" }).click();
	await page.getByLabel("Votre message privé").fill("Une première idée");
	await page.getByRole("button", { name: "Envoyer", exact: true }).click();
	await page.locator(".messages summary").getByText("modifier").click();
	await page.locator(".messages textarea").fill("Une **meilleure** idée");
	await page.locator(".messages button").getByText("Enregistrer").click();
	await expect(page.locator(".messages p")).toHaveText("Une meilleure idée");
	await expect(page.locator(".messages strong")).toHaveText("meilleure");
	await page.goto("/fr/ruth");
	await expect(page.locator("body")).not.toContainText("Une meilleure idée");
});

test("a manual language choice takes priority over detection", async ({ page }) => {
	await signIn(page, "en", "Ruth", "/en/add");
	await page.getByLabel("Name").fill("Cobalt");
	await page.getByLabel("Description").fill("A map of our neighbourhood.");
	await page.locator("details.more summary").last().click();
	await page.locator("#lang").selectOption("es");
	await page.getByRole("button", { name: "Publish" }).click();
	await expect(page.locator(".item-text p[lang=es]").first()).toContainText("A map of our neighbourhood.");
});

test("the search stays visible on desktop and mobile, larger on the front page", async ({ page }) => {
	for (const width of [1280, 390, 320]) {
		await page.setViewportSize({ width, height: 750 });
		for (const path of ["/fr", "/en/people"]) {
			await page.goto(path);
			const home = path === "/fr";
			const search = page.getByRole(home ? "main" : "banner").getByRole("search");
			await expect(page.getByRole("searchbox")).toHaveCount(1);
			await expect(search.getByRole("searchbox")).toBeInViewport();
			await expect(search.getByRole("button", { name: /Rechercher|Search/ })).toBeInViewport();
			expect(await search.locator("form").evaluate(el => el.clientWidth)).toBeLessThanOrEqual(home ? 640 : 360);
			expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
		}
	}
});

test("the original follows the text and precedes the comment controls", async ({ page }) => {
	await signIn(page, "fr", "Émile", "/fr/registres-anciens-transcrits");
	for (const path of ["/fr/registres-anciens-transcrits", "/en/transcribed-old-registers"]) {
		await page.goto(path);
		const original = page.locator(".threads > li > .original > summary");
		const actions = page.locator(".threads > li > .original + .message-foot");
		await expect(original).toHaveCSS("font-size", "13px");
		await expect(original).toHaveCSS("color", "rgb(138, 151, 169)");
		await expect(original.locator("svg")).toHaveCSS("stroke", "rgb(138, 151, 169)");
		await original.hover();
		await expect(original.locator(".when-closed")).toHaveCSS("color", "rgb(19, 62, 165)");
		for (const width of [1280, 375]) {
			await page.setViewportSize({ width, height: 800 });
			const box = (await original.boundingBox())!;
			expect(box.y + box.height).toBeLessThanOrEqual((await actions.boundingBox())!.y);
			await expect(actions.locator(".reply-link")).toBeVisible();
			await expect(actions.locator(".feedback button")).toBeVisible();
		}
	}
});

test("a community says what it gathers, and a list who uses each page", async ({ page }) => {
	await page.goto("/fr");
	await page.goto("/genealogy");
	const sentence = "Retrouver ses ancêtres, relier les arbres généalogiques et raconter la vie des familles.";
	await expect(page.locator("main .lead")).toHaveText(sentence);
	await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", new RegExp("^" + sentence));
	expect(await (await page.request.get("/genealogy.md")).text()).toContain(sentence);
	// The panel to copy lines up with the page on both sides.
	await page.setViewportSize({ width: 390, height: 844 });
	await page.getByText("Instructions pour mon IA").click();
	const [panel, text] = [await page.locator(".community-writing .copy-panel").boundingBox(), await page.locator("main .lead").boundingBox()];
	expect([panel!.x, panel!.width]).toEqual([text!.x, text!.width]);
	for (const path of ["/fr/communautes", "/en/communities"]) {
		await page.goto(path);
		const list = page.locator(".communities-list");
		await expect(list.locator(".meta a").first()).toBeVisible();
		await expect(list).not.toContainText(/\d+ (?:request|project|resource|member|demande|projet|ressource|membre)s?\b/i);
	}
	await expect(page.getByRole("main")).toContainText("Finding your ancestors, connecting family trees and telling the stories of families.");
	await page.goto("/fr/ressources");
	const entry = page.locator(".entries > li").filter({ hasText: "Lecteur d’arbres" });
	await expect(entry).toContainText("utilisé par 2 projets");
	await expect(entry.locator(".visits")).toHaveCount(0);
});

test("unread counts leave space for the logo beside the search", async ({ page }) => {
	await page.setViewportSize({ width: 961, height: 750 });
	await signIn(page, "fr", "Ruth", "/fr/petit-relief");
	await page.evaluate(async () => {
		await document.fonts.ready;
		for (const link of document.querySelectorAll(".account > a:not(.account-link)")) link.append(" (99)");
	});
	const logo = await page.locator(".site-name").boundingBox();
	const search = await page.getByRole("search").boundingBox();
	expect(logo!.x + logo!.width).toBeLessThan(search!.x);
});

test("home and privacy use the same introductions on the page and in previews", async ({ page }) => {
	for (const [path, title] of [
		["/fr", "Construisons en commun"], ["/en", "Let’s build it in common"],
		["/fr/confidentialite", "Confidentialité"], ["/en/privacy", "Privacy"],
	] as const) {
		await page.goto(path);
		await expect(page.locator("h1")).toHaveText(title);
		// The first line of the front page is a saying: previews keep what the site is for.
		const front = page.locator(".welcome .lead p:not(:first-child)");
		const lead = await front.count() ? (await front.allInnerTexts()).join(" ") : await page.locator("main .lead").first().innerText();
		await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", lead);
		await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", lead);
		if (path === "/fr" || path === "/en") {
			await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", title);
			await expect(page.locator('link[rel="icon"][type="image/png"][sizes="192x192"]')).toHaveAttribute("href", "/icon-192.png");
			const site = await page.locator('script[type="application/ld+json"]').evaluate((script) => JSON.parse(script.textContent!));
			expect(lead).toContain("We Build Open");
			expect(site).toMatchObject({
				"@type": "WebSite", name: "We Build Open",
				publisher: { "@type": "Organization", logo: new URL("/icon-512.png", page.url()).href },
			});
			await expect(page.locator("section[data-nosnippet] .entries")).toHaveCount(4);
			await expect(page.locator("section.example")).toHaveAttribute("data-nosnippet", "");
			expect(await front.evaluateAll((lines) => lines.every((line) => !line.closest("[data-nosnippet]")))).toBe(true);
			await expect(page.locator(".welcome").getByRole("searchbox")).toBeVisible();
			await expect(page.locator(".welcome")).not.toContainText(/sans compte|without an account/i);
		}
		if (path.startsWith("/fr")) {
			const copy = await page.locator(path === "/fr" ? ".welcome" : "main").innerText();
			expect(copy).not.toMatch(/(?<!\p{L})(tu|te|toi|ta|ton|tes)(?!\p{L})/iu);
		}
	}
});

test("a page is shared from plain links, and its address copies in one click", async ({ page, context, baseURL }) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	await page.goto("/fr/registres-anciens-transcrits");
	const share = page.locator(".actions-row.full .sharing");
	await share.getByTitle("Partager").click();
	await share.getByRole("button", { name: "Copier l’adresse" }).click();
	await expect(share.getByRole("status")).toHaveText("Adresse copiée");
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL}/fr/registres-anciens-transcrits`);
	await expect(share.getByRole("link", { name: "Bluesky" })).toHaveAttribute("target", "_blank");
	const mail = share.locator('a[href^="mailto:"]');
	await expect(mail).not.toHaveAttribute("target", "_blank");
	await expect(mail).toHaveAttribute("href", /%3A%2F%2F/);
	const href = await share.getByRole("link", { name: "Bluesky" }).getAttribute("href");
	expect(new URL(href!).searchParams.get("text")).toBe(
		`« Registres anciens transcrits » : une demande sur We Build Open, pour qu’on y réponde ensemble. ${baseURL}/fr/registres-anciens-transcrits`,
	);
	// The other text of the page still copies by itself.
	await page.getByText("Instructions pour mon IA").click();
	await page.getByRole("button", { name: "Copier le texte" }).click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Registres anciens transcrits");
	await expect(page.getByText("Ajouter un badge au README")).toHaveCount(0);
});

test("the people who look after a page get a badge for their repository", async ({ page, request }) => {
	await signIn(page, "fr", "Émile", "/fr/racines");
	await page.locator(".actions-row.full .sharing").getByTitle("Partager").click();
	const badgeAction = page.getByText("Ajouter un badge au README");
	await expect(page.locator(".readme .to-copy")).toBeHidden();
	await badgeAction.click();
	await expect(page.locator(".readme .to-copy")).toHaveText(/^\[!\[Racines\]\(http.*\/images\/badge\/fr\/racines\)\]\(http.*\/fr\/racines\)$/);
	const badge = await request.get("/images/badge/fr/racines");
	expect(badge.headers()["content-type"]).toContain("image/svg+xml");
	expect(await badge.text()).toContain("2 demandes ouvertes");
	expect(await (await request.get("/images/badge/en/dated-place-names")).text()).toContain("3 projects need it");
	expect((await request.get("/images/badge/fr/ruth")).status()).toBe(404);
	expect((await request.get("/images/badge/fr/nothing")).status()).toBe(404);
});

test("a community and the site can be followed by feed", async ({ page, request }) => {
	await page.goto("/fr");
	await page.goto("/genealogy");
	const address = await page.locator('link[type="application/atom+xml"]').getAttribute("href");
	const feed = await request.get(address!);
	expect(feed.headers()["content-type"]).toContain("application/atom+xml");
	const text = await feed.text();
	expect(text).toContain("<title>genealogy : nouveautés</title>");
	expect(text).toContain("<title>Anciens noms de lieux datés (demande)</title>");
	expect(text).not.toContain("/fr/ruth");
	expect(await page.evaluate((xml) => new DOMParser().parseFromString(xml, "text/xml").querySelector("parsererror"), text)).toBeNull();
	expect(await (await request.get("/feed.atom?lang=en")).text()).toContain("Join between relief tiles (request)");
	expect((await request.get("/nowhere.atom")).status()).toBe(404);
});

test("the thumb shows a total, then one count for each reaction, in both languages", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/racines");
	const picker = page.locator(".actions-row.full .reactions");
	await expect(picker.locator(".choices")).toBeHidden();
	await picker.hover();
	await expect(picker.getByRole("button")).toHaveCount(4);
	await expect(picker.getByRole("button").nth(2)).toHaveAccessibleName("J’adore");
	await picker.getByRole("button", { name: "J’adore" }).click();
	await expect(picker.locator("[data-choice=love] b")).toHaveText("1");
	const bounds = (await picker.boundingBox())!;
	await page.mouse.move(bounds.x + 500, bounds.y + 20);
	await expect(picker.locator(".total-reactions")).toBeVisible();
	await expect(picker.locator(".total-reactions b")).toHaveText("1");
	// One's own reaction is filled, before and after a reload, without a frame around it.
	for (const again of [false, true]) {
		if (again) await page.reload();
		await expect(picker.locator(".total-reactions img")).toHaveAttribute("src", "/reactions/love-on.svg");
		await expect(picker.locator("[data-choice=love] img")).toHaveAttribute("src", "/reactions/love-on.svg");
		await expect(picker.locator("[data-choice=like] img")).toHaveAttribute("src", "/reactions/like.svg");
		await expect(picker.locator("[data-choice=love]")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
		await expect(picker.locator("[data-choice=love]")).toHaveCSS("border-top-width", "0px");
	}
	await page.goto("/fr/connexion");
	await page.getByRole("button", { name: "Se déconnecter" }).click();
	await signIn(page, "en", "Émile", "/en/projects");
	const entry = page.locator(".entries > li").filter({ hasText: "Racines" }).first();
	const summary = entry.locator(".reactions > summary");
	await summary.focus();
	await page.keyboard.press("Enter");
	await page.keyboard.press("Tab");
	const like = entry.getByRole("button", { name: "Like" });
	await expect(like).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(entry.locator("[data-choice=like] b")).toHaveText("1");
	await expect(entry.locator("[data-choice=love] b")).toHaveText("1");
	await page.keyboard.press("Escape");
	await expect(summary).toBeFocused();
	await expect(entry.locator(".total-reactions b")).toHaveText("2");
});

test.describe("touch actions in a list", () => {
	test.use({ hasTouch: true, viewport: { width: 320, height: 720 }, reducedMotion: "reduce" });
	test("tap opens the choices or the share links for just this item", async ({ page }) => {
		await signIn(page, "fr", "Ruth", "/fr/projets");
		const entry = page.locator(".entries > li").filter({ hasText: "Racines" }).first();
		await entry.locator(".reactions summary").tap();
		const love = entry.getByRole("button", { name: "J’adore" });
		await expect(love).toBeVisible();
		await love.tap();
		await expect(love).toHaveAttribute("aria-pressed", "true");
		await entry.getByTitle("Partager").tap();
		await expect(love).toBeHidden();
		await expect(entry.locator(".to-copy")).toHaveText(/\/fr\/racines$/);
		await expect(page.locator(".sharing[open]")).toHaveCount(1);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
		await entry.getByTitle("Partager").tap();
		await expect(entry.locator(".to-copy")).toBeHidden();
	});
});

test("a smaller upright comment vote follows sign-in and translations independently of the request", async ({ page }) => {
	await page.goto("/en/transcribed-old-registers");
	const comment = page.locator("#message-m1 .feedback [data-choice]");
	const other = page.locator("#message-m2 .feedback [data-choice]");
	const request = page.locator(".actions-row.full .feedback [data-choice]");
	await expect(comment).toHaveAccessibleName("Upvote this comment");
	await comment.click();
	await page.getByRole("button", { name: "Continue with Google" }).click();
	await page.getByRole("button", { name: "Continue as Émile" }).click();
	await expect(comment).toBeFocused();
	await expect(comment).toHaveAttribute("aria-pressed", "false");
	await page.setViewportSize({ width: 320, height: 800 });
	const width = async (selector: string) => (await page.locator(selector).boundingBox())!.width;
	expect(await width("#message-m1 .feedback img")).toBeLessThan(await width(".actions-row.full .feedback .request-up"));
	expect((await comment.boundingBox())!.width).toBeGreaterThanOrEqual(44);
	expect((await comment.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	for (const file of ["up.svg", "up-on.svg"]) {
		expect(readFileSync("public/reactions/" + file, "utf8")).not.toContain("rotate");
	}
	await comment.click();
	await expect(comment).toHaveAttribute("aria-pressed", "true");
	await expect(comment.locator("img")).toHaveAttribute("src", "/reactions/up-on.svg");
	await expect(comment).toHaveText("1");
	await expect(other).toHaveText("");
	await expect(request).toHaveText("");
	await request.click();
	await expect(request).toHaveText("1");
	await page.goto("/fr/registres-anciens-transcrits");
	await expect(comment).toHaveAccessibleName(/Soutenir ce commentaire/);
	await expect(comment).toHaveAttribute("aria-pressed", "true");
	await comment.click();
	await expect(comment).toHaveAttribute("aria-pressed", "false");
	await expect(comment).toHaveText("");
	await expect(request).toHaveText("1");
	await page.reload();
	await expect(comment).toHaveText("");
	await expect(request).toHaveText("1");
});

test("an open request has just the Up vote, after share, and a project search", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/registres-anciens-transcrits");
	const row = page.locator(".actions-row.full");
	const up = row.getByRole("button", { name: /Soutenir cette demande/ });
	await expect(row.locator("[data-choice]")).toHaveCount(1);
	expect((await row.locator(".sharing summary").boundingBox())!.x).toBeLessThan((await up.boundingBox())!.x);
	await up.click();
	await expect(up).toHaveAttribute("aria-pressed", "true");
	await expect(up).toHaveText("1");
	await expect(up.locator(".request-up")).toHaveCSS("mask-image", /up-on\.svg/);
	await expect(up).toHaveCSS("color", "rgb(185, 70, 70)");
	await page.reload();
	await expect(up.locator(".request-up")).toHaveCSS("mask-image", /up-on\.svg/);
	await expect(up).toHaveCSS("color", "rgb(185, 70, 70)");
	await expect(up).toHaveAttribute("aria-pressed", "true");
	await up.click();
	await expect(up).toHaveAttribute("aria-pressed", "false");
	await expect(up.locator(".request-up")).toHaveCSS("mask-image", /up\.svg/);
	await expect(up).toHaveCSS("color", "rgb(185, 70, 70)");
	await expect(up).toHaveText("");
	await page.goto("/fr/raccord-entre-tuiles-de-relief");
	await page.getByText("J’en ai besoin aussi").click();
	const project = page.getByRole("combobox", { name: /Quel projet/ });
	await expect(project).toHaveValue("Vieux papiers");
	await project.fill("vieux");
	await page.getByRole("option", { name: "Vieux papiers" }).click();
	await expect(project).toHaveValue("Vieux papiers");
});

test("the name gets the cursor, and roadmap sections are larger than their entries", async ({ page }) => {
	await page.goto("/fr/ajouter?kind=project");
	await expect(page.locator("#title")).toBeFocused();
	await expect(page.getByText("Instructions pour mon IA")).toBeVisible();
	await page.goto("/fr/feuille-de-route");
	for (const width of [360, 1200]) {
		await page.setViewportSize({ width, height: 740 });
		const size = (tag: string) => page.locator(".roadmap " + tag).first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
		expect(await size("h2")).toBeGreaterThan(await size("h3"));
	}
});

test("a new request offers the two gestures and omits an empty count", async ({ page }) => {
	await signIn(page, "fr", "Ruth", "/fr/ajouter?kind=missing");
	await page.getByLabel("Que recherchez-vous").fill("Des cartes de sentiers");
	await page.getByLabel("Pour quel usage").fill("Préparer des randonnées");
	await page.getByLabel("Pour quel projet").fill("");
	await page.locator("#type").selectOption("data");
	await page.getByLabel("Communautés").fill("Cartes");
	await page.getByRole("button", { name: "Publier" }).click();
	await expect(page.locator(".request-support .total")).toHaveCount(0);
	await expect(page.locator("#neighbours")).toBeVisible();
	await expect(page.locator(".response-actions summary")).toHaveText(["Proposer une solution", "J’en ai besoin aussi"]);
	await page.evaluate(() => document.fonts.ready);
	for (const width of [1200, 375, 320]) {
		await page.setViewportSize({ width, height: 800 });
		const positions = await page.evaluate(() => {
			const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
			return {
				offer: box("#solve summary").top,
				reply: box("#reply").bottom, suggestions: box("#neighbours").top, width: document.documentElement.scrollWidth,
			};
		});
		expect(positions.offer).toBeLessThan(positions.reply);
		expect(positions.reply).toBeLessThan(positions.suggestions);
		expect(positions.width).toBe(width);
	}
});

test("projects and resources keep the description above the overview and end with community suggestions", async ({ page }) => {
	for (const [path, summary, overview] of [
		["/fr/racines", "Un arbre généalogique qu’une famille remplit à plusieurs.", "Racines est un arbre généalogique"],
		["/en/tree-reader", "Opens genealogy files.", "The Tree reader is a piece of code"],
	] as const) {
		await page.goto(path);
		await expect(page.locator(".item-text .lead:visible")).toHaveText(summary);
		await expect(page.locator(".item-text .lead + p:visible")).toContainText(overview);
		await expect(page.locator(".item-more > section:last-child > #neighbours")).toBeVisible();
		await expect(page.locator("#discussion")).toHaveCount(1);
		for (const width of [1280, 375]) {
			await page.setViewportSize({ width, height: 800 });
			const layout = await page.evaluate(() => {
				const size = (selector: string) => parseFloat(getComputedStyle(document.querySelector(selector)!).fontSize);
				return {
					description: size(".item-text .lead"), overview: size(".item-text .lead + p"), body: size("body"),
					reply: document.querySelector("#reply")!.getBoundingClientRect().bottom,
					suggestions: document.querySelector("#neighbours")!.getBoundingClientRect().top,
				};
			});
			expect(layout.description).toBeGreaterThan(layout.body);
			expect(layout.overview).toBe(layout.body);
			expect(layout.reply).toBeLessThan(layout.suggestions);
		}
	}
	const original = page.locator(".page-tools .original summary");
	await expect(original).toHaveCSS("color", "rgb(138, 151, 169)");
	await original.hover();
	await expect(original).toHaveCSS("color", "rgb(19, 62, 165)");
	await original.click();
	// One switch turns the title and every text of the page, in place.
	await expect(page.locator("h1")).toHaveText(/^Lecteur d’arbres/, { useInnerText: true });
	await expect(page.locator(".item-text .lead:visible")).toHaveText("Ouvre les fichiers de généalogie.");
	await expect(page.getByText("Le Lecteur d’arbres est un bout de code")).toBeVisible();
	await expect(page.getByText("Opens genealogy files.").first()).toBeHidden();
	await original.click();
	await expect(page.locator("h1")).toHaveText(/^Tree reader/, { useInnerText: true });
	await expect(page.locator(".item-text .lead:visible")).toHaveText("Opens genealogy files.");
});

test("the switch of a page leaves the messages alone, and the lists keep their place", async ({ page }) => {
	await page.goto("/en/transcribed-old-registers");
	const tasks = page.locator(".request-details .pair ul:visible").last();
	// How far the list starts from its title, wherever the page is scrolled.
	const gap = () => tasks.evaluate((list) => list.getBoundingClientRect().top - list.closest("section")!.querySelector("h2")!.getBoundingClientRect().bottom);
	const before = await gap();
	await page.locator(".page-tools .original summary").click();
	await expect(tasks).toContainText("Relire 420 pages");
	expect(await gap()).toBeCloseTo(before, 1);
	await expect(page.getByText("Agreed on keeping the spelling.")).toBeVisible();
	await page.locator("li > .original summary").click();
	await expect(page.getByText("D’accord pour garder l’orthographe.")).toBeVisible();
	await expect(page.getByText("Agreed on keeping the spelling.")).toBeHidden();
});

test("a tag has one English name and its own page, separate from communities", async ({ page }) => {
	for (const path of ["/fr", "/fr/communautes", "/fr/ajouter"]) {
		await page.goto(path);
		await expect(page.getByRole("main")).toContainText("Cartes");
		await expect(page.locator(".communities, .communities-list, .names").filter({ hasText: "Randonnée" })).toHaveCount(0);
	}
	await page.goto("/fr/petit-relief");
	const row = (name: string) => page.locator(".facts tr").filter({ has: page.getByRole("rowheader", { name, exact: true }) });
	await expect(row("Communauté").getByRole("link")).toHaveText(["Cartes"]);
	const labels = row("Étiquettes").getByRole("link");
	await expect(labels).toHaveText(["Hiking", "3D printing"]);
	const colours = await labels.evaluateAll((all) => all.map((one) => getComputedStyle(one.firstElementChild!).backgroundColor));
	expect(new Set(colours).size).toBe(2);
	for (const label of await labels.all()) expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(43);
	await labels.first().click();
	await expect(page).toHaveURL("/fr/tags/hiking-Q12014035");
	await expect(page.locator("h1 .label")).toHaveText("Hiking");
	await expect(page.getByRole("link", { name: "Rejoindre la communauté" })).toHaveCount(0);
	await page.goto("/fr/recherche?q=randonn%C3%A9e");
	await expect(page.getByRole("heading", { name: "Étiquette", exact: true })).toBeVisible();
	await expect(page.locator("main .label")).toHaveAttribute("href", "/fr/tags/hiking-Q12014035");
});
