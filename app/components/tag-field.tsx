import { MAX_TAGS, topicId, topicName, TOPICS } from "~/lib/domain/tags";
import type { FormError } from "~/lib/http/forms";
import { labelColours } from "~/lib/views/present";
import { ErrorText } from "./forms";
import { useTexts } from "./shell";

/** A short list, shown whole: nothing to search, a box to tick. */
export function TagField({ value = "", error }: { value?: string; error?: FormError }) {
	const { t, lang } = useTexts();
	const chosen = value.split(",").map(topicId);
	return (
		<fieldset className="topic-field" aria-describedby={error ? "tags-error" : undefined}>
			<legend>{t("tags.label", { max: String(MAX_TAGS) })}</legend>
			{/* Says that the boxes were shown, even when none is ticked. */}
			<input type="hidden" name="asksTags" value="yes" />
			<div className="topic-picks">
				{TOPICS.toSorted((a, b) => topicName(lang, a).localeCompare(topicName(lang, b), lang)).map(topic => (
					<label key={topic.id} className={`label label-${labelColours([topic.id])[0]}`}>
						<input type="checkbox" name="tags" value={topic.id} defaultChecked={chosen.includes(topic.id)} />
						<span>{topicName(lang, topic)}</span>
					</label>
				))}
			</div>
			<ErrorText error={error} id="tags-error" />
		</fieldset>
	);
}
