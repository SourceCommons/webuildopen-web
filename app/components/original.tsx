import type { ReactNode } from "react";
import type { Provenance, WritingLang } from "~/lib/domain/types";
import { fromLanguage, useTexts } from "./shell";

/** The same disclosure on pages and messages, usable without JavaScript. */
export function Original({ from, provenance, children }: {
	from: WritingLang;
	provenance: Provenance | null;
	children: ReactNode;
}) {
	const { lang, t } = useTexts();
	const source = t(provenance === "automatic" ? "translation.automatic" : "translation.done", {
		from: fromLanguage(lang, from),
	});
	return (
		<details className="original">
			<summary title={source}>
				<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none"
					stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
					<path d="M2 5h13M8.5 2v3M12.5 5C11 11 7 15 2.5 17M5 8c1.2 3 3.6 5.4 6 6.5M12 22l5-12 5 12M13.7 18h6.6" />
				</svg>
				<span className="link-like">{t("translation.see_original")}</span>
			</summary>
			<div lang={from}>{children}</div>
		</details>
	);
}
