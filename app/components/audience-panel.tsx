import { useMatches, useRouteLoaderData } from "react-router";
import { sections } from "~/lib/audience";
import { isPeople, isResource } from "~/lib/domain/types";
import { pagePath } from "~/lib/i18n/paths";
import type { Flash } from "~/lib/session/session";
import { useShell, useTexts } from "./shell";
import script from "./audience.js?raw";

const confirmations: Partial<Record<Flash, string>> = {
	published: "item_published", project_ready: "item_published", project_added: "item_published",
	existing: "existing_item_chosen", edited: "item_edited",
	needed: "request_supported", joined: "existing_item_chosen", built: "request_fulfilled",
	replied: "public_reply_posted", linked: "link_added", confirmed: "use_confirmed",
	signed_in: "sign_in_completed", sign_in_cancelled: "sign_in_cancelled",
	sign_in_failed: "sign_in_failed", sign_in_expired: "sign_in_failed",
};

/** Select from the resolved route, never from the address, the title or the text of a link. */
export function Audience() {
	const shell = useShell();
	const { lang, t } = useTexts();
	const route = useMatches().at(-1);
	const item = useRouteLoaderData<typeof import("../routes/item").loader>(lang + "/item")?.item;
	const add = useRouteLoaderData<typeof import("../routes/add").loader>(lang + "/add");
	const search = useRouteLoaderData<typeof import("../routes/search").loader>(lang + "/search");
	if (!shell?.audience) return null;

	const section = sections.safeParse(route?.id.replace(/^(fr|en|routes)\//, ""));
	const page = section.success && route?.loaderData && !(section.data === "sign-in" && shell.user)
		? section.data : undefined;
	const kind = item ? item.missing ? item.stage === "build" ? "build" : "missing" : isPeople(item.type) ? "profile"
		: isResource(item.type) ? "resource" : item.type : add?.kind;
	const count = search?.query ? search.entries.length + search.communities.length : undefined;
	const results = count === undefined ? undefined : count === 0 ? "none" : count === 1 ? "one" : "many";
	return (
		<>
			<section id="audience" hidden aria-label={t("audience.title")} data-nosnippet=""
				data-page={page} data-kind={kind} data-results={results}
				data-resource={item && isResource(item.type) ? item.type : undefined}
				data-member={Boolean(shell.user)} data-confirmed={shell.flash && confirmations[shell.flash]}>
				<p>{t("audience.question")} <a href={pagePath(lang, "privacy")}>{t("nav.privacy")}</a></p>
				<div>
					<button type="button" value="no">{t("audience.decline")}</button>
					<button type="button" value="yes">{t("audience.accept")}</button>
				</div>
			</section>
			<script dangerouslySetInnerHTML={{ __html: script }} />
		</>
	);
}
