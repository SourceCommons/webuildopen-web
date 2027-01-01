import type { ReactNode } from "react";
import type { Provenance, WritingLang } from "~/lib/domain/types";
import { fromLanguage, useTexts } from "./shell";

interface Source {
	from: WritingLang;
	provenance: Provenance | null;
}

/**
 * The switch between a translation and its original, usable without JavaScript. It holds no text:
 * while it is open, the styles show `.as-written` where `.translation` was.
 */
export function OriginalSwitch({ from, provenance }: Source) {
	const { lang, t } = useTexts();
	const source = t(provenance === "automatic" ? "translation.automatic" : "translation.done", {
		from: fromLanguage(lang, from),
	});
	return (
		<details className="original">
			<summary title={source}>
				<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
					stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
					<path d="M2 5h13M8.5 2v3M12.5 5C11 11 7 15 2.5 17M5 8c1.2 3 3.6 5.4 6 6.5M12 22l5-12 5 12M13.7 18h6.6" />
				</svg>
				<span className="link-like when-closed">{t("translation.see_original")}</span>
				<span className="link-like when-open">{t("translation.see_translation")}</span>
			</summary>
		</details>
	);
}

/** A translated text and its original, in the same place. Without an original, the text is always shown. */
export function Translated({ original, from, ofPage, inline, children }: {
	original?: ReactNode;
	from: WritingLang;
	/** One switch turns every text of a page. A message has its own. */
	ofPage?: boolean;
	inline?: boolean;
	children: ReactNode;
}) {
	if (!original) return children;
	const Box = inline ? "span" : "div";
	const scope = ofPage ? " of-page" : "";
	return <>
		<Box className={`translation${scope}`}>{children}</Box>
		<Box className={`as-written${scope}`} lang={from}>{original}</Box>
	</>;
}
