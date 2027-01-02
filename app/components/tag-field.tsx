import { MAX_TAGS, TAGS, tagTerms, tagById } from "~/lib/domain/tags";
import { tagDetails } from "~/lib/http/tags";
import type { FormError } from "~/lib/http/forms";
import { TAGS_INTEGRITY } from "~/lib/http/security";
import { ErrorText } from "./forms";
import { useTexts } from "./shell";

function readDetails(data: string) {
	try { return tagDetails.parse(JSON.parse(data)).filter(tag => !tagById.has(tag.id)); }
	catch { return []; }
}

export function TagField({ value = "", error, data = "[]", suggest, topics }: {
	value?: string; error?: FormError; data?: string; suggest?: boolean; topics?: string;
}) {
	const { t, lang } = useTexts();
	const extra = readDetails(data);
	return <div className="field" data-tags={MAX_TAGS} data-none={t("tags.none")} data-full={t("tags.full")}
		data-source={`/${lang}/actions/tags`} data-suggest={suggest || undefined} data-topics={topics}
		data-wait={t("tags.wait")} data-retry={t("tags.retry")} data-placeholder={t("tags.placeholder")} data-remove={t("tags.remove")}>
		<label htmlFor="tags">{t("tags.label")}</label>
		<p className="hint" id="tag-hint">{t("tags.hint")}</p>
		<input type="hidden" name="tagPicker" value="1" />
		<input type="hidden" name="tagData" defaultValue={JSON.stringify(extra)} />
		<select id="tags" multiple name="tags" defaultValue={value.split(",")} aria-describedby="tag-hint">
			{[...TAGS, ...extra].map(tag => <option key={tag.id} value={tag.id} data-extra={!tagById.has(tag.id) || undefined} data-name={tag.name} data-terms={tagTerms(tag).join("|")}>
				{tag.name}{tag.fr !== tag.name && " · " + tag.fr}
			</option>)}
		</select>
		<div hidden className="tag-control">
			<div className="selected-tags" />
			<div className="tag-query">
				<input id="tag-search" maxLength={80} role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded="false"
					aria-controls="tag-options" aria-describedby="tag-hint tag-status" aria-invalid={!!error || undefined} />
				<div className="mention-menu"><div role="listbox" aria-label={t("facts.topics")} id="tag-options" hidden /></div>
			</div>
			<div className="hint" id="tag-status" role="status" />
		</div>
		<ErrorText error={error} />
		<script src="/tags.js" integrity={TAGS_INTEGRITY} defer />
	</div>;
}
