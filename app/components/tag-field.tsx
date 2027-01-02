import { MAX_TAGS, topicId, topicName, topicFor, TOPICS } from "~/lib/domain/tags";
import type { FormError } from "~/lib/http/forms";
import { TAG_PICKER_INTEGRITY } from "~/lib/http/security";
import { plural } from "~/lib/i18n/messages";
import { labelColours } from "~/lib/views/present";
import type { TagChoice } from "~/lib/views/topics";
import { ErrorText } from "./forms";
import { useTexts } from "./shell";

export function TagField({ value = "", error, choices }: { value?: string; error?: FormError; choices?: TagChoice[] }) {
	const { t, lang } = useTexts();
	const chosen = value.split(",").map(topicId);
	const options = choices ?? TOPICS.map(({ id }) => ({ id, count: 0, terms: [] }));
	const extra = chosen.filter(id => !options.some(tag => tag.id === id)).map(id => ({ id, count: 0, terms: [] }));
	return (
		<fieldset className="topic-field" aria-describedby={error ? "tags-error" : undefined}>
			<legend>{t("tags.label", { max: String(MAX_TAGS) })}</legend>
			<input type="hidden" name="asksTags" value="yes" />
			{choices && <div className="keyword">
				<input type="text" name="keyword" maxLength={20} autoComplete="off" aria-label={t("tags.keyword")}
					placeholder={t("tags.keyword")} data-add={t("tags.new")} data-select={t("tags.choose")} data-near={t("tags.near")} />
				<button className="as-link" type="button" hidden>{t("tags.keyword")}</button>
				<output aria-live="polite" />
			</div>}
			<div className="topic-picks">
				{[...extra, ...options].map(({ id, count, terms }) => {
					const topic = topicFor(id);
					if (!topic) return null;
					const amount = plural(lang, "count.projects", count);
					return <label key={id} className={`label label-${labelColours([id])[0]}`}
						data-names={choices ? [topic.name, topic.fr, ...topic.terms, ...topic.also].join("|") : undefined}
						data-words={terms.length ? terms.map(([term, weight]) => term + ":" + weight).join(" ") : undefined}>
						<input type="checkbox" name="tags" value={id} defaultChecked={chosen.includes(id)} title={choices ? amount : undefined} />
						<span>{topicName(lang, topic)}{choices && <small aria-hidden="true">{count}</small>}</span>
					</label>;
				})}
			</div>
			<ErrorText error={error} id="tags-error" />
			{choices && <script src="/tag-picker.js" integrity={TAG_PICKER_INTEGRITY} defer />}
		</fieldset>
	);
}
