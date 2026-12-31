import { homePath, pagePath } from "~/lib/i18n/paths";
import { useShell, useTexts } from "./shell";

/** Nothing at this address: offer to search, or to say that it is missing. */
export function NotFoundView() {
	const { lang, t } = useTexts();
	const path = useShell()?.path ?? "";
	let last = path.split("/").filter(Boolean).slice(1).at(-1) ?? "";
	try {
		last = decodeURIComponent(last);
	} catch {
		last = "";
	}
	const guess = last.replace(/[-_.]+/g, " ").trim().slice(0, 60);
	return (
		<>
			<h1 className="sentence">{t("page.not_found.title")}</h1>
			<p className="lead">{t("page.not_found.text")}</p>
			<form className="inline-form" action={pagePath(lang, "search")}>
				<label htmlFor="not-found-query">{t("search.label")}</label>
				<div className="row">
					<input id="not-found-query" type="search" name="q" defaultValue={guess} />
					<button className="primary">{t("search.button")}</button>
				</div>
			</form>
			<p className="row">
				<a className="button" href={pagePath(lang, "add", { kind: "missing" })}>
					{t("page.not_found.create")}
				</a>
				<a className="button" href={homePath(lang)}>{t("page.back_home")}</a>
			</p>
		</>
	);
}
