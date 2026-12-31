import type { FormError } from "~/lib/http/forms";
import { socialProfile, type TeamMember } from "~/lib/domain/team";
import type { ItemRef } from "~/lib/views/present";
import { CsrfField, useTexts } from "./shell";
import { ErrorText } from "./forms";
import { ItemLink, NetworkIcon } from "./items";

export type Member = TeamMember & { ref: ItemRef | null };

export function MemberName({ member }: { member: Member }) {
	const { t } = useTexts();
	if (member.ref) return <ItemLink item={member.ref} />;
	const href = socialProfile(member);
	if (!href) return <>{t("team.email_pending")} · {member.id.slice(0, 5)}</>;
	return <a href={href} rel="ugc nofollow noopener"><NetworkIcon site={member.network === "github" ? "GitHub" : "X"} />{member.handle}</a>;
}

function Fields({ member }: { member?: Member }) {
	return <>
		<CsrfField />
		<input type="hidden" name="intent" value="team" />
		{member && <input type="hidden" name="member" value={member.id} />}
	</>;
}

export function TeamEditor({ members, open, error }: { members: Member[]; open: boolean; error?: FormError }) {
	const { t } = useTexts();
	const managers = members.filter(m => m.profile && m.role !== "contributor");
	const lastManager = managers.length === 1 ? managers[0] : undefined;
	return (
		<details id="team" className="team" open={open || !!error}>
			<summary><img src="/team.svg" alt="" width="20" height="20" /><span className="link-like">{t("team.manage")}</span></summary>
			<ErrorText error={error} />
			{members.map(m => (
				<div className="team-member" key={m.id}>
					<div>
						<b><MemberName member={m} /></b>
						<div className="meta">{t(`team.${m.role}`)} · {t(m.visible ? "team.visible" : "team.hidden")}
							{m.network && m.handle && <> · {t("team.pending")}</>}
						</div>
					</div>
					<form method="post" className="row">
						<Fields member={m} />
						<button className="as-link" name="operation" value={m.visible ? "hide" : "show"}>
							{t(m.visible ? "team.hide" : "team.show")}
						</button>
						{m.role !== "owner" && m !== lastManager && <>
							{(m.ref || m.role === "maintainer") && <button className="as-link" name="operation" value={m.role === "maintainer" ? "contributor" : "maintainer"}>
								{t(m.role === "maintainer" ? "team.demote" : "team.promote")}
							</button>}
							<button className="as-link" name="operation" value="remove">{t("team.remove")}</button>
						</>}
						{m.role === "owner" && m.handle && (
							<button className="as-link" name="operation" value="cancel">{t("team.cancel")}</button>
						)}
					</form>
					{m.role !== "owner" && (m.ref?.verified || m.handle) && (
						<details className="transfer">
							<summary><span className="link-like">{t(m.handle ? "team.designate" : "team.transfer")}</span></summary>
							<form method="post" className="stack">
								<Fields member={m} />
								<p>{t(m.handle ? "team.designation" : "team.warning", { name: m.handle ?? m.ref?.title ?? "" })}</p>
								<button name="operation" value="owner">{t("team.confirm")}</button>
							</form>
						</details>
					)}
				</div>
			))}
			<form method="post" className="stack">
				<Fields />
				<label htmlFor="team-id"><b>{t("team.add")}</b></label>
				<div className="team-id">
					<div role="radiogroup" aria-label={t("team.network")}>
						{(["email", "github", "x"] as const).map(network => {
							const label = network === "email" ? t("team.email") : network === "github" ? "GitHub" : "X";
							return (
								<label key={network} title={label}>
									<input className="visually-hidden" type="radio" name="network" value={network}
										defaultChecked={network === "email"} aria-label={label} />
									<img src={`/providers/${network}.svg`} alt="" width="18" height="18" />
								</label>
							);
						})}
					</div>
					<input id="team-id" autoComplete="off" autoCapitalize="none" spellCheck={false} name="identifier" required maxLength={254} placeholder={t("team.identifier")} />
				</div>
				<div className="row">
					<select name="operation" aria-label={t("team.role")}>
						<option value="contributor">{t("team.credit")}</option>
						<option value="maintainer">{t("team.manage_private")}</option>
						<option value="owner">{t("team.owner_social")}</option>
					</select>
					<button>{t("team.add_button")}</button>
				</div>
				<details className="team-rights meta">
					<summary className="link-like">{t("team.rights")}</summary>
					<p>{t("team.hint")}</p>
				</details>
			</form>
		</details>
	);
}
