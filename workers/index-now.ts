import { isPeople, LANGS } from "../app/lib/domain/types";
import { inLang, itemPath, itemSlug, RESERVED_SLUGS } from "../app/lib/i18n/paths";
import type { Repository } from "../app/lib/repository/types";

/** Public on purpose: search engines read it at /<key>.txt to check that the notice comes from this site (indexnow.org). */
export const INDEX_NOW_KEY = "9a628250fe94003ef4ed6281843706ba";

/**
 * Tells the search engines that share IndexNow, Bing among them, which public page has just changed.
 * They read it within hours instead of weeks. Profiles are left out: nobody asked to be announced.
 */
export async function announce(
	repository: Pick<Repository, "findItem">, request: Request, response: Response, origin: string, send: typeof fetch = fetch,
): Promise<void> {
	const destination = response.headers.get("Location");
	if (request.method !== "POST" || response.status !== 303 || !destination || new URL(request.url).pathname.startsWith("/actions/")) return;
	const [slug, ...rest] = new URL(destination, origin).pathname.split("/").filter(Boolean);
	if (!slug || rest.length > 0 || RESERVED_SLUGS.has(slug)) return;
	try {
		const found = await repository.findItem("en", itemSlug(decodeURIComponent(slug)));
		if (!found || !("item" in found) || isPeople(found.item.type)) return;
		const path = itemPath(found.item.slugs.en);
		const answer = await send("https://api.indexnow.org/indexnow", {
			method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
			body: JSON.stringify({
				host: new URL(origin).host, key: INDEX_NOW_KEY,
				urlList: LANGS.map((lang) => origin + inLang(lang, path)),
			}),
		});
		if (!answer.ok) console.error(`IndexNow answered ${answer.status}`);
	} catch {
		// The page is online either way: search engines also read the sitemap.
		console.error("IndexNow could not be reached");
	}
}
