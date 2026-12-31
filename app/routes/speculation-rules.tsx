import { bothLangs, pagePath } from "~/lib/i18n/paths";

/** Pages that change something when they are read, or that belong to one person. */
const LEFT_OUT = (["news", "signIn", "add"] as const).flatMap((page) => Object.values(bothLangs((lang) => `${pagePath(lang, page)}*`)));

const RULES = {
	prefetch: [{
		where: {
			and: [
				// Opening an item records a visit. Only prefetch the directory menu.
				{ selector_matches: ".menu a" },
				{ href_matches: "/*" },
				{ not: { href_matches: [...LEFT_OUT, "/auth/*", "/actions/*", "/*.md"] } },
				// Reading a page in the other language is remembered, pointing at it must not be.
				// The current page is left out too: a message posted there would be missing.
				{ not: { selector_matches: "[hreflang], [target], [aria-current=page], [href*='#']" } },
			],
		},
		eagerness: "moderate",
	}],
};

/** Which links the browser may fetch as soon as someone points at them. */
export function loader() {
	return Response.json(RULES, {
		headers: { "Content-Type": "application/speculationrules+json", "Cache-Control": "public, max-age=86400" },
	});
}
