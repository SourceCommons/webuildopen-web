import { data, redirect } from "react-router";
import { declaresLang } from "~/lib/http/lang";
import { FORMER_PAGES, FORMER_TABS, formerLang, HOME, inLang, itemPath, itemSlug, pagePath } from "~/lib/i18n/paths";
import type { Repository } from "~/lib/repository/types";
import { getServices } from "~/lib/services.server";
import type { Route } from "./+types/former-address";

/** Every address used to start with /fr or /en. Each one still leads to its page. */
async function destination(repository: Repository, request: Request): Promise<string> {
	const url = new URL(request.url);
	const lang = formerLang(url.pathname) ?? "en";
	const [first = "", ...rest] = url.pathname.split("/").filter(Boolean).slice(1);
	const [, name = "", extension = ""] = /^(.*?)(\.md)?$/.exec(first) ?? [];
	// What was written in the address is kept for whoever declares no language, and for what programs read.
	const declares = !extension && declaresLang(request);
	const to = (path: string) => declares ? path + url.search : inLang(lang, path + url.search);
	if (!first) return to(HOME);
	if (["actions", "tags"].includes(first)) return to(`/${[first, ...rest].join("/")}`);
	const page = FORMER_PAGES[name.toLowerCase()];
	if (page) return to(pagePath(page) + extension + rest.map((part) => "/" + (part === "brouillons" ? "drafts" : part)).join(""));
	const tab = FORMER_TABS[rest[0] ?? ""];
	if (rest.length > 1 || (rest.length === 1 && !tab)) throw data(null, { status: 404 });
	let slug: string;
	try {
		slug = itemSlug(decodeURIComponent(name));
	} catch {
		throw data(null, { status: 404 });
	}
	let found = await repository.findItem(lang, slug);
	if (found && "movedTo" in found) found = await repository.findItem("en", found.movedTo);
	if (!found || !("item" in found)) throw data(null, { status: 404 });
	return to(itemPath(found.item.slugs.en, tab) + extension);
}

export async function loader({ request, context }: Route.LoaderArgs) {
	return redirect(await destination(getServices(context).repository, request), { status: 301, headers: { Vary: "Accept-Language" } });
}

/** A form opened before the addresses changed still goes through. */
export async function action({ request, context }: Route.ActionArgs) {
	return redirect(await destination(getServices(context).repository, request), 307);
}

export default function FormerAddress() {
	return null;
}
