import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/robots";

/**
 * In the demo nothing is disallowed here on purpose: a search engine has to
 * open a page to read its "noindex", which every answer carries.
 */
export function loader({ context }: Route.LoaderArgs) {
	const { config, origin } = getServices(context);
	const body =
		config.mode === "demo"
			? "# Demo: every page is marked noindex.\n"
			: `User-agent: *\nDisallow: /actions/\nDisallow: /auth/\nDisallow: /examples/\n\nSitemap: ${origin}/sitemap.xml\n`;
	return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
