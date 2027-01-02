import type { ReactNode } from "react";
import { RESOURCE_TYPES, WRITING_LANGS, type WritingLang } from "~/lib/domain/types";
import { slugify } from "~/lib/domain/text";
import type { TextLimits } from "~/lib/domain/limits";
import type { FormError, FormErrors } from "~/lib/http/forms";
import { languageName } from "~/lib/i18n/messages";
import { useLang, useTexts } from "./shell";

export function DiscardDraft({ id }: { id?: string }) {
	const { t } = useTexts();
	return id ? <>
		<input type="hidden" name="draft" value={id} />
		<button className="as-link" name="discard" value="yes" formNoValidate>{t("add.discard")}</button>
	</> : null;
}

export function ErrorText({ error, id }: { error: FormError | null | undefined; id?: string }) {
	const { t } = useTexts();
	if (!error) return null;
	return (
		<p className="error" id={id}>
			{t("error.prefix")} {t(error.key, error.params)}
		</p>
	);
}

interface FieldProps {
	mentions?: boolean;
	id: string;
	name: string;
	label: ReactNode;
	hint?: ReactNode;
	error?: FormError;
	defaultValue?: string;
	maxLength?: number;
	required?: boolean;
	autoFocus?: boolean;
	rows?: number;
	type?: "text" | "url" | "email" | "search";
	lang?: string;
	autoComplete?: string;
	placeholder?: string;
	list?: string;
}

/** A label, an optional hint, the field, and its error in full words. */
export function Field({ mentions, id, label, hint, error, rows, type = "text", ...input }: FieldProps) {
	const count = id === "summary" && input.maxLength;
	const described = [count && "summary-count", hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
	const shared = {
		id,
		// A goal is one plain sentence.
		"data-markdown": input.name !== "goal" && (rows && rows > 1) || input.name === "summary" ? "" : undefined,
		...input,
		"data-mentions": mentions || ["title", "summary", "body", "already", "todo", "goal"].includes(input.name) ? "" : undefined,
		// The page comes back on the first field to correct.
		autoFocus: error !== undefined || input.autoFocus,
		"aria-describedby": described || undefined,
		"aria-invalid": error ? true : undefined,
	};
	return (
		<div className="field">
			<label htmlFor={id}>{label}</label>
			{hint && (
				<p className="hint" id={`${id}-hint`}>
					{hint}
				</p>
			)}
			{rows ? <textarea rows={rows} {...shared} /> : (
				// An address may be typed without its "https://": the browser would refuse it.
				<input {...(type === "url" ? { type: "text", inputMode: "url", autoCapitalize: "none", spellCheck: false } : { type })} {...shared} />
			)}
			{count && <span className="char-count" id="summary-count" hidden />}
			<ErrorText error={error} id={`${id}-error`} />
		</div>
	);
}

/** The questions and limits stay the same when a request is reopened. */
export function RequestFields({ values, limits, errors, lang, focusTitle, typeField, isSection }: {
	values: Partial<Record<"title" | "summary" | "goal" | "body" | "already" | "todo", string>>;
	limits: TextLimits;
	errors: FormErrors;
	lang?: string;
	focusTitle?: boolean;
	/** The type is chosen when creating a request, before any optional questions. */
	typeField?: ReactNode;
	/** For a section of a group build, the goal comes right after the description. */
	isSection?: boolean;
}) {
	const { t } = useTexts();
	const questions = [
		["title", "add.title.missing", 1, limits.title],
		["summary", "add.summary.missing", 3, limits.summary],
		["goal", "field.goal", 2, limits.goal],
		["body", "field.body", 3, limits.body],
		["already", "field.already", 2, limits.listField],
		["todo", "field.todo", 2, limits.listField],
	] as const;
	const fields = questions.map(([name, label, rows, maxLength]) => {
		const required = name === "title" || name === "summary";
		return (
			<Field key={name} id={name} name={name} label={required ? t(label) : t("form.optional", { label: t(label) })}
				lang={lang} rows={rows} maxLength={maxLength} required={required}
				{...{ autoFocus: name === "title" && focusTitle }}
				defaultValue={values[name]} error={errors[name]} />
		);
	});
	if (!typeField) return fields;
	const first = isSection ? 3 : 2;
	const open = questions.slice(first).some(([name]) => values[name] || errors[name]);
	return <>
		{fields.slice(0, first)}
		{typeField}
		<details className="more request-extra" open={open}>
			<summary>{t("add.request_details")}</summary>
			<div className="stack wide">{fields.slice(first)}</div>
		</details>
	</>;
}

/** What a project lets others reuse: it then also shows among the resources. */
export function OffersField({ value = "" }: {
	/** Types between commas. */
	value?: string;
}) {
	const { t } = useTexts();
	const offered = value.split(",");
	return (
		<fieldset className="communities">
			<legend>{t("form.optional", { label: t("form.offers") })}</legend>
			{/* Says that the boxes were shown, even when none is ticked. */}
			<input type="hidden" name="asksOffers" value="yes" />
			<div className="picks">
				{RESOURCE_TYPES.map((type) => (
					<label key={type}>
						<input type="checkbox" name="offers" value={type} defaultChecked={offered.includes(type)} />
						<span>{t(`type.${type}`)}</span>
					</label>
				))}
			</div>
		</fieldset>
	);
}

const same = (a: string) => (b: string) => slugify(a) === slugify(b);

/** The communities of a page: tick those that exist, type the others. */
export function CommunityField({ label, known, ids, value = "", error }: {
	label: string;
	known: string[];
	ids?: Record<string, string>;
	/** Names between commas. */
	value?: string;
	error?: FormError;
}) {
	const { t } = useTexts();
	const names = value.split(/[,;\n]/).map((name) => name.trim()).filter(Boolean);
	const others = names.filter((name) => !known.some(same(name)));
	const input = { id: "spaces", name: "spaces", maxLength: 240, defaultValue: others.join(", ") };
	if (known.length === 0) return <Field {...input} label={label} hint={t("add.spaces_hint")} error={error} />;
	return (
		<fieldset className="communities">
			<legend>{label}</legend>
			<div className="picks">
				{known.map((name) => (
					<label key={name}>
						<input type="checkbox" name="picked" value={name} data-space={ids?.[name]} defaultChecked={names.some(same(name))} />
						<span>{name}</span>
					</label>
				))}
			</div>
			<Field {...input} label={t("add.spaces_other")} hint={t("add.spaces_commas")} error={error} />
		</fieldset>
	);
}

/** Which language someone writes in. The page's language comes first. */
export function LanguageField({ id, value }: { id: string; value?: string }) {
	const lang = useLang();
	const { t } = useTexts();
	const others = WRITING_LANGS.filter((code) => code !== lang).toSorted((a, b) =>
		languageName(lang, a).localeCompare(languageName(lang, b), lang),
	);
	return (
		<div className="field">
			<label htmlFor={id}>{t("form.language")}</label>
			<select id={id} name="lang" defaultValue={value ?? "auto"}>
				<option value="auto">{t("form.auto_language")}</option>
				{[lang, ...others].map((code: WritingLang) => (
					<option key={code} value={code}>
						{languageName(lang, code)}
					</option>
				))}
			</select>
		</div>
	);
}
