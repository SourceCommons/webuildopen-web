import { TagField } from "./tag-field";
import type { TextLimits } from "~/lib/domain/limits";
import { RESOURCE_TYPES } from "~/lib/domain/types";
import type { FormErrors } from "~/lib/http/forms";
import { pagePath } from "~/lib/i18n/paths";
import { ADD_KINDS, type AddKind } from "~/lib/views/addition";
import type { ItemRef } from "~/lib/views/present";
import { EditorScript, PageField } from "./suggestions";
import { CommunityField, ErrorText, Field, LanguageField, OffersField, RequestFields } from "./forms";
import { ImageField } from "./item-image";
import { ItemLink, ItemSeries } from "./items";
import { CsrfField, Rich, TextToCopy, useShell, useTexts } from "./shell";

interface AddFormProps {
	kind: AddKind;
	values: Record<string, string>;
	errors: FormErrors;
	canIllustrate: boolean;
	reselect?: boolean;
	hasDraft: boolean;
	fromAction: boolean;
	expired: boolean;
	/** The space someone comes from. */
	space: string;
	/** The address already held the words of the form. */
	suggested: boolean;
	/** What to give to one's assistant to get this page written. */
	writing: string | null;
	imported: "example" | "read" | "unknown" | null;
	known: ItemRef[];
	/** Names of the busiest spaces. */
	spaces: string[];
	spaceIds: Record<string, string>;
	projects: ItemRef[];
	/** The requests that a group build can gather, and the ones already ticked. */
	requests: ItemRef[];
	/** What this page is for: a request to answer or to need, or a group build to complete. */
	purpose: { kind: "solution" | "need" | "section"; ref: ItemRef } | null;
	repositories: { name: string; url: string }[];
	limits: TextLimits;
}

/** One address for importing and publishing. Only clicking the grey suggestion accepts it. */
function AddressField({ kind, values, imported, known, repositories, limits, errors, hasDraft }: AddFormProps) {
	const { lang, t } = useTexts();
	const recent = repositories[0];
	const focus = { autoFocus: !!errors.url || (kind === "resource" && !values.url && !Object.keys(errors).length) };
	return (
		<div className="field repository-field" data-endpoint={`/${lang}/actions/import`}
			data-filled={t("add.import.filled")} data-unknown={t("add.import.unknown")} data-example={t("add.import.example")}
			data-owner={t("facts.github_owner")} data-org={t("facts.github_org")} data-loading={t("add.import.loading")}>
			<input type="hidden" name="importedFields" value={values.importedFields ?? (hasDraft ? "legacy" : "")} />
			<label htmlFor="url">{t(kind === "project" ? "add.project.url" : "form.address")}</label>
			<div className="suggestions">
				<input id="url" name="url" inputMode="url" autoCapitalize="none" spellCheck={false}
					autoComplete="off" maxLength={limits.url} required={kind !== "project"} defaultValue={values.url}
					{...focus} aria-invalid={errors.url ? true : undefined}
					aria-describedby={errors.url ? "url-error" : "url-hint import-status"} placeholder=" "
					list={recent ? "repositories" : undefined} />
				{recent && (
					<>
						<button type="button" className="recent-repo" hidden data-url={recent.url}>
							<img src="/providers/github.svg" width="16" height="16" alt="GitHub" />
							<span>{recent.name}</span>
						</button>
						<datalist id="repositories">
							{repositories.map(one => <option key={one.url} value={one.url} label={one.name}>{one.name}</option>)}
						</datalist>
					</>
				)}
			</div>
			<noscript><button name="intent" value="prefill" formNoValidate>{t("add.import.button")}</button></noscript>
			<ErrorText error={errors.url} id="url-error" />
			<p id="url-hint" className="hint">{t("add.import.hint")}</p>
			<p id="import-status" className="meta" role="status">
				{known.length > 0 ? <Rich k="add.import.known" items={<ItemSeries items={known} tags />} />
					: imported && t(imported === "read" ? "add.import.filled" : `add.import.${imported}`)}
			</p>
		</div>
	);
}

/** The usual fields of a repository, nothing more. */
export function AddForm(props: AddFormProps) {
	const { kind, values, errors, spaces, projects, limits } = props;
	const { lang, t } = useTexts();
	const takesRepository = kind === "project" || kind === "resource";
	const isRequest = kind === "missing";
	const isBuild = kind === "build";
	const { purpose } = props;
	const sections = (values.sections ?? "").split(",");
	const user = useShell()?.user;
	const focusTitle = !values.title && (kind !== "resource" || !!values.url) && !Object.keys(errors).length;
	const typeField = (
		<div className="field resource-type">
			<label htmlFor="type">{t("built.type")}</label>
			<select id="type" name="type" defaultValue={values.type || ""} required
				aria-invalid={errors.type ? true : undefined} aria-describedby={errors.type ? "type-error" : undefined}
				{...{ autoFocus: !!errors.type }}>
				<option value="">{t("add.type_choose")}</option>
				{RESOURCE_TYPES.map(type => <option key={type} value={type}>{t(`add.example.${type}`)}</option>)}
			</select>
			<ErrorText error={errors.type} id="type-error" />
		</div>
	);
	return (
		<>
			<h1>{t(`add.link.${kind}`)}</h1>
			<nav className="filters" aria-label={t("add.kinds")}>
				<ul>
					{ADD_KINDS.filter((other) => other !== "standard" || kind === other).map((other) => (
						<li key={other}>
							<a href={pagePath(lang, "add", { kind: other, ...(props.space ? { community: props.space } : {}) })} aria-current={other === kind ? "page" : undefined}>
								{t(`add.kind.${other}`)}
							</a>
						</li>
					))}
				</ul>
			</nav>
			{purpose && <p className="tagline"><Rich k={`add.for.${purpose.kind}`} page={<ItemLink item={purpose.ref} newTab />} /></p>}
			{props.expired && <p role="alert" className="error">{t("add.expired")}</p>}
			{!props.hasDraft && (
				<div className="fill-ins">
					{props.writing && (
						<details className="fill-in">
							<summary>{t("writing.title")}</summary>
							<TextToCopy>{props.writing}</TextToCopy>
						</details>
					)}
				</div>
			)}
			{props.suggested && <p role="status">{t("writing.review")}</p>}
			{props.hasDraft && (
				<form method="post" id="discard-page">
					<CsrfField />
					<input type="hidden" name="kind" value={kind} />
				</form>
			)}
			<form method="post" data-write={kind} data-blank={pagePath(lang, "add", { kind })} data-returned={props.fromAction || undefined}
				data-saved={props.hasDraft || undefined} encType={user && props.canIllustrate ? "multipart/form-data" : undefined} action={props.expired ? pagePath(lang, "add", { kind }) : undefined} className={`stack wide editor${isRequest ? " wanting" : isBuild ? " building" : ""}`}>
				<CsrfField />
				{takesRepository && <AddressField {...props} />}
				<input type="hidden" name="kind" value={kind} />
				{takesRepository && <input type="hidden" name="forRequest" value={values.forRequest ?? ""} />}
				{isRequest && <input type="hidden" name="forBuild" value={values.forBuild ?? ""} />}
				{isRequest ? (
					<RequestFields isSection={purpose?.kind === "section"} values={values} errors={errors} limits={limits} focusTitle={focusTitle} typeField={typeField} />
				) : <>
					<Field id="title" name="title" rows={1} {...{ autoFocus: focusTitle }} maxLength={limits.title}
						required error={errors.title} defaultValue={values.title} label={t(isBuild ? "add.title.build" : "add.title.default")} />
					<Field id="summary" name="summary" maxLength={limits.summary} required error={errors.summary}
						rows={3} label={t("add.summary.default")} defaultValue={values.summary} />
				</>}
				{isBuild && <Field id="goal" name="goal" rows={2} maxLength={limits.goal} required error={errors.goal}
					label={t("field.goal")} defaultValue={values.goal} />}
				{isBuild && props.requests.length > 0 && (
					<fieldset className="communities">
						<legend>{t("add.build.sections")}</legend>
						<div className="picks">
							{props.requests.map((request) => (
								<label key={request.id}>
									<input type="checkbox" name="section" value={request.id} defaultChecked={sections.includes(request.id)} />
									<span>{request.title}</span>
								</label>
							))}
						</div>
					</fieldset>
				)}
				{kind === "project" && <OffersField value={values.offers} />}
				{kind === "resource" && typeField}
				{props.canIllustrate && <ImageField guest={!user} draftKey={values.imageKey ?? ""} error={errors.image} reselect={props.reselect && !values.imageKey} />}
				{kind === "standard" && (
					<Field id="url" name="url" type="url" maxLength={limits.url} error={errors.url}
						defaultValue={values.url} label={t("add.standard.url")} required />
				)}
				{isRequest && projects.length > 0 && (
					<div className="field">
						<label htmlFor="project">{t("add.missing.project")}</label>
						<PageField id="project" pages={projects} value={values.project} optional />
					</div>
				)}
				{takesRepository && <TagField value={values.tags} data={values.tagData} suggest={!props.fromAction && !props.hasDraft} topics={values.topics} error={errors.tags} />}
				<CommunityField label={t("add.spaces")} known={spaces} ids={props.spaceIds} value={values.spaces} error={errors.spaces} />
				<details className="more" open={Boolean(values.license || errors.license || (values.lang && values.lang !== lang && values.lang !== "auto"))}>
					<summary>{t(takesRepository ? "add.details" : "form.language")}</summary>
					<div className="stack">
						{takesRepository && (
							<Field
								id="license" name="license" label={t("form.license")}
								maxLength={limits.license} error={errors.license} defaultValue={values.license}
							/>
						)}
						<LanguageField id="lang" value={values.lang} />
					</div>
				</details>
				{kind === "resource" && (
					<label className="choice">
						<input type="checkbox" name="maintain" value="yes" defaultChecked={values.maintain === "yes"} />
						<span>{t("add.resource.maintain")}</span>
					</label>
				)}
				<ErrorText error={errors.form} />
				<div className="publish-row">
					<button name="intent" value="check" className="primary">{t("add.publish")}</button>
					{props.hasDraft ? (
						<button className="as-link" form="discard-page" name="intent" value="discard" formNoValidate>{t("add.discard")}</button>
					) : <button className="as-link" type="button" data-erase hidden>{t("add.discard")}</button>}
				</div>
			</form>
			{(takesRepository || isRequest) && <EditorScript />}
		</>
	);
}
