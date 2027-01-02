import { AUDIENCES, FILE_LIMITS, FILE_TYPES, type PromptFile } from "~/lib/domain/ratings";
import type { FormErrors } from "~/lib/http/forms";
import { PROMPT_FILES_INTEGRITY } from "~/lib/http/security";
import { promptPath } from "~/lib/i18n/paths";
import type { TagChoice } from "~/lib/views/topics";
import { ErrorText, Field } from "./forms";
import { CsrfField, useShell, useTexts } from "./shell";
import { TagField } from "./tag-field";

/** What the script needs to check files before they leave, in the words of the page. */
export function useFileRules(used: { files: number; bytes: number }) {
	const { t } = useTexts();
	return JSON.stringify({
		used, types: FILE_TYPES, limits: FILE_LIMITS,
		many: { everyone: t("error.files.many"), experts: t("error.files.many_pro") },
		heavy: { everyone: t("error.files.heavy"), experts: t("error.files.heavy_pro") },
		one: t("error.files.one"), type: t("error.files.type"), empty: t("error.files.empty"), lost: t("error.files.lost"),
		prefix: t("error.prefix"), remove: t("prompt.files_remove"), sending: t("prompt.files_sending"), kept: t("prompt.files_kept"), pro: t("prompt.to_pro"),
	});
}

export const ACCEPTED_FILES = FILE_TYPES.map((type) => `.${type}`).join(",");
export const FileScript = () => <script src="/prompt-files.js" integrity={PROMPT_FILES_INTEGRITY} defer />;

/** A title, the prompt, its files, and who reviews it. */
export function PromptForm({ values, errors, limits, topics, files, hasDraft, returned }: {
	values: Record<string, string>; errors: FormErrors; limits: { title: number; prompt: number }; topics: TagChoice[];
	/** The files of a prompt that exists. They are added and removed on its page. */
	files?: PromptFile[];
	hasDraft?: boolean; returned?: boolean;
}) {
	const { t } = useTexts();
	const shell = useShell();
	const rules = useFileRules({ files: 0, bytes: 0 });
	const experts = values.audience === "experts";
	return (
		<form method="post" className="stack wide editor prompt-form" data-write={files ? undefined : "prompt"} data-blank={promptPath()}
			data-returned={returned || undefined} data-saved={hasDraft || undefined}>
			<CsrfField />
			<Field id="title" name="title" mentions={false} label={t("prompt.name")} maxLength={limits.title} required error={errors.title} defaultValue={values.title} />
			<div className="field">
				<label htmlFor="prompt">{t("prompt.body")}</label>
				<textarea id="prompt" name="body" rows={9} maxLength={limits.prompt} required defaultValue={values.body} className="prompt-body"
					aria-invalid={errors.body ? true : undefined} aria-describedby={errors.body ? "prompt-error" : undefined} />
				<ErrorText error={errors.body} id="prompt-error" />
			</div>
			<fieldset className="audience">
				<legend>{t("prompt.audience")}</legend>
				{AUDIENCES.map((audience) => (
					<label key={audience} className="choice">
						<input type="radio" name="audience" aria-label={t(`prompt.${audience}`)} aria-describedby={`audience-${audience}`} value={audience} defaultChecked={experts === (audience === "experts")} />
						<span><b>{t(`prompt.${audience}`)}</b><br /><span className="meta" id={`audience-${audience}`}>{t(`prompt.${audience}_text`)}</span></span>
					</label>
				))}
			</fieldset>
			{(!files || files.length > 0) && <fieldset className="prompt-files" data-files={files ? undefined : rules}>
				<legend>{t("prompt.files")}</legend>
				{!files && <>
					<p className="hint">
						<span className="for-everyone">{t("prompt.files_everyone")}</span><span className="for-experts">{t("prompt.files_experts")}</span>
					</p>
					<noscript><p className="hint">{t("prompt.files_guest")}</p></noscript>
					<input type="hidden" name="kept" value="" />
					{/* No name: the page of the prompt sends each file on its own, once the prompt exists. */}
					<label className="button" hidden>{t("prompt.files_add")}<input type="file" multiple accept={ACCEPTED_FILES} className="visually-hidden" /></label>
				</>}
				<ul className="file-list">{files?.map(({ id, name }) => <li key={id}>{name}</li>)}</ul>
				<div className="file-status" role="status" />
				<label className="choice">
					<input type="checkbox" name="shareFiles" value="yes" defaultChecked={values.shareFiles === "yes"} />
					<span>{t("prompt.share_files")}</span>
				</label>
			</fieldset>}
			<TagField choices={topics} value={values.tags} error={errors.tags} />
			<ErrorText error={errors.form} />
			<div className="publish-row">
				<button name="intent" value="save" className="primary">
					{files ? t("edit.button") : <><span className="for-everyone">{t("add.publish")}</span><span className="for-experts">{t("pro.join")}</span></>}
				</button>
				{!files && (hasDraft
					? <button className="as-link" name="intent" value="discard" formNoValidate>{t("add.discard")}</button>
					: <button className="as-link" type="button" data-erase hidden>{t("add.discard")}</button>)}
			</div>
			<p className="meta for-experts">{t("pro.free")}</p>
			{!files && shell && <FileScript />}
		</form>
	);
}
