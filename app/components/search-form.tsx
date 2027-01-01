import { LIMITS } from "~/lib/domain/limits";
import { homePath, pagePath } from "~/lib/i18n/paths";
import { useShell, useTexts } from "./shell";

/** The same search everywhere: in the header, and in large on the front page. */
export function SearchForm({ large = false }: { large?: boolean }) {
	const shell = useShell();
	const { lang, t } = useTexts();
	return (
		<search>
			<form className={large ? "search large" : "search"} action={pagePath(lang, "search")}>
				<input
					id="site-search"
					type="search"
					enterKeyHint="search"
					name="q"
					maxLength={LIMITS.query}
					aria-label={t("search.label")}
					placeholder={t("search.placeholder")}
					defaultValue={shell?.query}
				/>
				{shell?.path === homePath(lang) && <input type="hidden" name="from" value="home" />}
				<button aria-label={t("search.button")} title={t("search.button")}>
					<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
						<circle cx="10" cy="10" r="7" />
						<path d="m15 15 6 6" strokeLinecap="round" />
					</svg>
				</button>
			</form>
		</search>
	);
}
