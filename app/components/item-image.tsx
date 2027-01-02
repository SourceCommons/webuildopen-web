import { LIMITS } from "~/lib/domain/limits";
import paste from "./paste.js?raw";
import type { FormError } from "~/lib/http/forms";
import { ErrorText } from "./forms";
import { useTexts } from "./shell";

export function ItemImage({ id, version, title, draft }: { id: string; version: string; title: string; draft?: boolean }) {
	const { t } = useTexts();
	const src = draft ? `/images/drafts/${id}/${version}` : `/images/${id}/${version}`;
	return (
		<a className="item-image" href={src} data-close={t("image.close")}>
			<img src={src} alt={t("image.open", { title })} />
		</a>
	);
}

export function ImageField({ current, error, reselect, guest, draftKey }: {
	guest?: boolean;
	draftKey?: string;
	current?: { id: string; version: string; title: string } | null;
	error?: FormError;
	reselect?: boolean;
}) {
	const { t } = useTexts();
	return (
		<div className="field image-field" hidden={guest} data-guest={guest || undefined}>
			{draftKey !== undefined && <input type="hidden" name="imageKey" value={draftKey}
				data-missing={t("image.again")} data-unavailable={t("image.unavailable")} />}
			<label htmlFor="image">{t(current ? "image.replace" : "image.add")}</label>
			{current && (
				<>
					<ItemImage {...current} />
					<input type="hidden" name="imageVersion" value={current.version} />
				</>
			)}
			{reselect && <p className="hint" id="image-hint"><strong>{t("image.again")}</strong></p>}
			<div className="row image-source">
				<input id="image" name={guest ? undefined : "image"} type="file" accept="image/png,image/jpeg,image/webp"
					aria-invalid={error ? true : undefined} aria-describedby={[reselect && "image-hint", error && "image-error"].filter(Boolean).join(" ") || undefined} />
				<button type="button" hidden data-paste={t("image.paste_hint")} data-invalid={t("image.paste_invalid")}
					data-max={LIMITS.photoBytes} data-heavy={t("error.photo.heavy")}>{t("image.paste")}</button>
			</div>
			<p className="meta" role="status" />
			<button type="button" className="image-preview" aria-label={t("image.preview")} data-close={t("image.close")}>
				<canvas hidden />
			</button>
			{draftKey !== undefined && <button className="as-link" type="button" data-clear-image hidden>{t("image.remove")}</button>}
			<script dangerouslySetInnerHTML={{ __html: paste }} />
			{current && (
				<label className="choice">
					<input type="checkbox" name="removeImage" value="yes" />
					{t("image.remove")}
				</label>
			)}
			<ErrorText error={error} id="image-error" />
		</div>
	);
}
