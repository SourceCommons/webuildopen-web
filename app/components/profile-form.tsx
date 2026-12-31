import { useLocation } from "react-router";
import type { FormError, FormErrors } from "~/lib/http/forms";
import { ErrorText, Field } from "./forms";
import { CsrfField, useTexts } from "./shell";

type Picture = { value: string; src: string; alt: string };

export interface ProfileFormProps {
	values: Record<string, string>;
	errors: FormErrors;
	pictures: Picture[];
	contacts: string[];
	photo: string | null;
	kept: Picture | null;
	more: boolean;
	lost: boolean;
	/** Which series of drawings is shown. */
	series: number;
	limits: { title: number; summary: number; body: number; url: number };
	/** Set when the words are still in another language. */
	textLang?: string;
}

/** Everything about oneself on one screen: the picture, then the words. */
export function ProfileForm({ values, contacts, errors, pictures, series, limits, textLang, photo, kept, more, lost }: ProfileFormProps) {
	const { t } = useTexts();
	const { pathname } = useLocation();
	const pictureError = errors.picture ?? (lost ? { key: "error.drawing.taken" as const } : null);
	return (
		<form method="post" action={pathname} className="stack wide">
			<CsrfField />
			{/* The first button is the one the Enter key presses: it has to be the one that saves. */}
			<button name="intent" value="profile" className="visually-hidden" tabIndex={-1} aria-hidden="true" />
			<input type="hidden" name="series" value={series} />
			<Field
				id="name" name="name" label={t("field.title")} maxLength={limits.title} required error={errors.name}
				defaultValue={values.name}
			/>
			<fieldset className="pictures" id="pictures" aria-describedby={pictureError ? "picture-error" : undefined}>
				<legend>{t("profile.picture")}</legend>
				{photo && (
					<label className="choice">
						<input type="radio" name="picture" value="photo" defaultChecked={values.picture === "photo"} />
						<img src={photo} width="64" height="64" alt="" />
						{t("profile.photo")}
					</label>
				)}
				<ErrorText id="picture-error" error={pictureError} />
				{kept && (
					<div className="choice kept">
						<input type="hidden" name="kept" value={kept.value} />
						<img src={kept.src} width="44" height="44" alt={kept.alt} />
						{t("profile.kept")}
					</div>
				)}
				<div className="animals">
					{pictures.map(({ value, src, alt }, index) => (
						<label key={value} title={alt}>
							<input
								type="radio" name="picture" value={value} defaultChecked={values.picture === value}
								aria-describedby={pictureError ? "picture-error" : undefined}
								// oxlint-disable-next-line jsx-a11y/no-autofocus
								autoFocus={Boolean(pictureError && index === 0 && !errors.name)}
							/>
							<img src={src} width="72" height="72" alt={alt} />
						</label>
					))}
				</div>
				{more && (
					<button name="intent" value="drawings" formAction="#pictures" formNoValidate>
						{t(series === 0 ? "profile.expand" : "profile.more")}
					</button>
				)}
			</fieldset>
			<Field
				id="summary" name="summary" label={t("field.summary")} lang={textLang}
				maxLength={limits.summary} error={errors.summary} defaultValue={values.summary}
			/>
			<Field
				id="body" name="body" label={t("field.body")} rows={6} lang={textLang}
				maxLength={limits.body} error={errors.body} defaultValue={values.body}
			/>
			<Field
				id="url" name="url" type="url" label={t("profile.url")} maxLength={limits.url}
				error={errors.url} defaultValue={values.url} list={contacts.length ? "contact-links" : undefined}
			/>
			{contacts.length > 0 && (
				<datalist id="contact-links">
					{contacts.map((url) => <option key={url} value={url}>{url}</option>)}
				</datalist>
			)}
			<ErrorText error={errors.form} />
			<button name="intent" value="profile" className="primary">
				{t("edit.button")}
			</button>
		</form>
	);
}

/** Sends a photo from one's own computer or phone. Apart, because a file is sent on its own. */
export function PhotoForm({ hasOwn, error }: { hasOwn: boolean; error?: FormError }) {
	const { t } = useTexts();
	return (
		<>
			<details className="photo-upload" open={Boolean(error)}>
				<summary>{t("profile.send_title")}</summary>
				<form method="post" encType="multipart/form-data" className="stack wide">
					<CsrfField />
					<input type="hidden" name="intent" value="photo" />
					<div className="field">
						<label htmlFor="photo" className="visually-hidden">{t("profile.send_label")}</label>
						<p className="hint" id="photo-hint">
							{t("profile.send_hint")}
						</p>
						<input id="photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" required aria-describedby="photo-hint" />
					</div>
					<ErrorText error={error} />
					<button>{t("profile.send_button")}</button>
				</form>
			</details>
			{hasOwn && (
				<form method="post">
					<CsrfField />
					<input type="hidden" name="intent" value="photo" />
					<button className="as-link" name="remove" value="yes">
						{t("profile.remove_photo")}
					</button>
				</form>
			)}
		</>
	);
}
