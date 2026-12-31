import { guessLang } from "~/lib/domain/text";
import type { AdditionResult } from "~/lib/views/addition";
import { evidenceText } from "~/lib/views/present";
import { Markdown } from "./markdown";
import { ErrorText } from "./forms";
import { ImageField } from "./item-image";
import { ItemLink, ItemSeries, NeededText, Tags } from "./items";
import { CsrfField, Rich, useTexts } from "./shell";

/** Fields of this step, that must not also travel as hidden ones. */
const OWN_FIELDS = new Set(["intent", "choice", "imageKey"]);

/**
 * Only shown when something looks alike: joining it comes first, so that one
 * need, or one thing, has one page.
 */
export function AddCheck({
	result, check, canIllustrate,
}: {
	canIllustrate: boolean;
	result: AdditionResult;
	check: NonNullable<AdditionResult["check"]>;
}) {
	const { lang, t } = useTexts();
	const { errors, values } = result;
	const { candidates, projects, title, summary } = check;
	const detected = values.lang === "auto" ? guessLang(summary) : values.lang;
	const written = detected === lang ? undefined : detected ?? undefined;
	return (
		<>
			<h1>{t("add.check.title")}</h1>
			<div lang={written}>
				<b>{title}</b>
				<Markdown value={summary} />
				{result.kind === "missing" && (["body", "already", "todo"] as const).map(name =>
					values[name] && <Markdown key={name} list={name !== "body"} value={values[name]} />)}
			</div>
			{projects.length > 0 && (
				<p>
					<Rich k="add.check.same_project" projects={<ItemSeries items={projects} tags />} />{" "}
					{result.kind === "project" && t("add.check.join")}
				</p>
			)}
			<form method="post" encType={canIllustrate ? "multipart/form-data" : undefined} className="addition">
				<CsrfField />
				{Object.entries(values)
					.filter(([name]) => !OWN_FIELDS.has(name))
					.map(([name, value]) => (
						<input key={name} type="hidden" name={name} value={value} />
					))}
				{candidates.length > 0 && (
					<>
						<h2>{t("add.check.found")}</h2>
						<fieldset className="candidates">
							<legend>{t("add.check.question")}</legend>
							{candidates.map(({ ref, summary: line, summaryLang, needed, evidence }) => (
								<div key={ref.id} className="candidate">
									<label className="choice">
										<input type="radio" name="choice" value={ref.id} required defaultChecked={values.choice === ref.id} />
										<span>
											{t("add.check.same")} <b lang={ref.titleLang ?? undefined}>{ref.title}</b>
											<Tags type={ref.type} missing={ref.missing} />
										</span>
									</label>
									<Markdown value={line} lang={summaryLang ?? undefined} />
									<p>
										{needed === null ? <span className="meta">{evidenceText(lang, evidence)}</span> : <NeededText value={needed} />}{" "}
										<ItemLink item={ref} label={t("add.check.see")} newTab />
									</p>
								</div>
							))}
							<div className="candidate">
								<label className="choice">
									<input type="radio" name="choice" value="new" required defaultChecked={values.choice === "new"} />
									<span>{t("add.check.different", { name: title })}</span>
								</label>
							</div>
						</fieldset>
						<ErrorText error={errors.choice} />
					</>
				)}
				{canIllustrate && (result.reselect || values.imageKey) && <ImageField draftKey={values.imageKey ?? ""} error={errors.image} reselect={!values.imageKey} />}
				<ErrorText error={errors.form} />
				<div className="row">
					<button name="intent" value="publish" className="primary">
						{t(candidates.length > 0 ? "add.check.confirm" : "add.check.publish")}
					</button>
					<button name="intent" value="back" formNoValidate>
						{t("add.check.back")}
					</button>
				</div>
			</form>
		</>
	);
}
