import { ErrorText } from "./forms";
import { CsrfField, useTexts } from "./shell";
import { StageIcon } from "./stage-icon";
import { InviteForm } from "./team";
import type { FormError } from "~/lib/http/forms";

/** What the team of a group build does under its title: invite someone, and change the drawing. */
export function BuildTeam({ manage, drawing, error }: {
	/** Where invitations go. Null for the people who do not manage the team. */
	manage: string | null;
	/** Null where the site keeps no file. */
	drawing: { version: string | null } | null;
	error?: FormError;
}) {
	const { t } = useTexts();
	if (!manage && !drawing) return null;
	return (
		<div className="build-team">
			{manage && (
				<details className="fill-in" id="invite">
					<summary><StageIcon name="add" size={17} /> {t("team.invite")}</summary>
					<InviteForm action={manage} />
				</details>
			)}
			{drawing && (
				<details className="fill-in" id="drawing" open={Boolean(error)}>
					<summary><StageIcon name="draw" size={17} /> {t(drawing.version ? "backdrop.change" : "backdrop.add")}</summary>
					<form method="post" className="stack" encType="multipart/form-data">
						<CsrfField />
						<input type="hidden" name="intent" value="backdrop" />
						<input type="hidden" name="previous" value={drawing.version ?? ""} />
						<div className="field">
							<label htmlFor="backdrop">{t("backdrop.file")}</label>
							<p className="hint" id="backdrop-hint">{t("backdrop.hint")}</p>
							<input id="backdrop" name="backdrop" type="file" accept="image/svg+xml,.svg" required aria-describedby="backdrop-hint" />
						</div>
						<ErrorText error={error} />
						<button>{t(drawing.version ? "backdrop.replace_button" : "backdrop.add_button")}</button>
					</form>
					{drawing.version && (
						<form method="post">
							<CsrfField />
							<input type="hidden" name="intent" value="unpaint" />
							<input type="hidden" name="previous" value={drawing.version} />
							<button className="as-link">{t("backdrop.remove")}</button>
						</form>
					)}
				</details>
			)}
		</div>
	);
}
