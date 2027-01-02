import type { Page } from "@playwright/test";
import { LANG_COOKIE } from "../../app/lib/http/lang";

const TEXTS = {
	fr: { google: "Continuer avec Google", as: "Continuer comme" },
	en: { google: "Continue with Google", as: "Continue as" },
};

/** Opens a page in one language, as someone who chose it would: "fr:/projects". */
export async function visit(page: Page, address: string) {
	const [, lang = "en", path = address] = /^(fr|en):(.*)$/s.exec(address) ?? [];
	await page.context().addCookies([{ name: LANG_COOKIE, value: lang, domain: "localhost", path: "/" }]);
	return page.goto(path);
}

/** Signs in as one of the two demo people, and comes back to `next`. */
export async function signIn(page: Page, lang: "fr" | "en", name: "Émile" | "Ruth", next: string) {
	const { google, as } = TEXTS[lang];
	await visit(page, `${lang}:/sign-in?next=${encodeURIComponent(next)}`);
	await page.getByRole("button", { name: google }).click();
	await page.getByRole("button", { name: `${as} ${name}` }).click();
}
