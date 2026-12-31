import type { FormError } from "~/lib/http/forms";
import type { MessageKey } from "~/lib/i18n/messages";
import { pagePath } from "~/lib/i18n/paths";
import type { LinkProposal } from "~/lib/views/links-view";
import type { ItemRef } from "~/lib/views/present";
import relations from "./relations.js?raw";
import { ErrorText } from "./forms";
import { ItemLink } from "./items";
import { CsrfField, useTexts } from "./shell";

/** "out:uses" is worded "uses", "in:uses" is worded "used by". */
function choiceKey(choice: string): MessageKey {
	const [direction, verb] = choice.split(":");
	return `verb.${verb}.${direction}` as MessageKey;
}

/** Type a name or paste an address, then pick the verb among those that fit. */
export function LinkForm({
	here, linking, error, editing = false,
}: {
	here: ItemRef;
	editing?: boolean;
	linking: { query: string; proposals: LinkProposal[]; mine: { id: string; sentence: string }[] };
	error?: FormError;
}) {
	const { lang, t } = useTexts();
	const { query, proposals, mine } = linking;
	return (
		<div className="linking" data-here={here.id} data-endpoint={`/${lang}/actions/relations`} data-editing={editing || undefined}
			data-none={t("link.none")} data-impossible={t("link.impossible")} data-retry={t("link.retry")} data-failed={t("link.failed")}
			data-linked={t("flash.linked")} data-unlinked={t("flash.unlinked")}>
			<form action={`${here.href}#links`} className="stack" target={editing ? "_blank" : undefined}>
				<label className={here.missing && !editing ? "visually-hidden" : undefined} htmlFor="link-query">{t("link.label")}</label>
				<div className="row">
					<div className="suggestions">
						<input id="link-query" name="link" placeholder={t("link.placeholder")} defaultValue={query} maxLength={200} autoComplete="off" required />
						<div className="suggested" role="listbox" id="related" aria-label={t("item.links")} hidden />
					</div>
					<button>{t("link.find")}</button>
				</div>
			</form>
			<form method="post" className="action selected-page" action={here.href} hidden>
				<CsrfField />
				<input type="hidden" name="intent" value="link" />
				<input type="hidden" name="other" />
				<span>{here.title}</span>
				<select name="choice" aria-label={t("item.links")} />
				<a href={here.href}>{here.title}</a>
				<button>{t("link.button")}</button>
			</form>
			<p className="meta" role="status" />
			<ErrorText error={error} />
			{query && proposals.length === 0 && (
				<p className="proposal">
					{t("link.none")}{" "}
					<a href={pagePath(lang, "add", { kind: "missing", title: query })}>{t("link.create")}</a>
				</p>
			)}
			{proposals.map(({ ref, choices }) => (
				<div className="proposal" key={ref.id}>
					{choices.length === 0 ? (
						<p>
							<ItemLink item={ref} tags /> <span className="meta">{t("link.impossible")}</span>
						</p>
					) : (
						<form method="post" className="action">
							<CsrfField />
							<input type="hidden" name="intent" value="link" />
							<input type="hidden" name="other" value={ref.id} />
							<span>{here.title}</span>
							<select name="choice" aria-label={t("link.verb", { title: ref.title })}>
								{choices.map((choice) => (
									<option key={choice} value={choice}>
										{t(choiceKey(choice))}
									</option>
								))}
							</select>
							<span>
								<ItemLink item={ref} tags />
							</span>
							<button>{t("link.button")}</button>
						</form>
					)}
				</div>
			))}
			<details className="more" hidden={!mine.length}>
				<summary>{t("link.remove_open")}</summary>
				<form method="post" className="action" action={here.href} target={editing ? "_blank" : undefined}>
					<CsrfField />
					<input type="hidden" name="intent" value="unlink" />
					<label htmlFor="unlink">{t("link.remove_which")}</label>
					<select id="unlink" name="link">
						{mine.map(({ id, sentence }) => (
							<option key={id} value={id}>
								{sentence}
							</option>
						))}
					</select>
					<button>{t("link.remove_button")}</button>
				</form>
			</details>
			<script dangerouslySetInnerHTML={{ __html: relations }} />
		</div>
	);
}
