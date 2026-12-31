import type { Page } from "@playwright/test";

const TEXTS = {
	fr: { path: "/fr/connexion", google: "Continuer avec Google", as: "Continuer comme" },
	en: { path: "/en/sign-in", google: "Continue with Google", as: "Continue as" },
};

/** Signs in as one of the two demo people, and comes back to `next`. */
export async function signIn(page: Page, lang: "fr" | "en", name: "Émile" | "Ruth", next: string) {
	const { path, google, as } = TEXTS[lang];
	await page.goto(`${path}?next=${encodeURIComponent(next)}`);
	await page.getByRole("button", { name: google }).click();
	await page.getByRole("button", { name: `${as} ${name}` }).click();
}
