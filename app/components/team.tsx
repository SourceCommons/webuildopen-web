import type { FormError } from "~/lib/http/forms";
import { NETWORKS, socialProfile, type TeamMember } from "~/lib/domain/team";
import type { ItemRef } from "~/lib/views/present";
import { CsrfField, useTexts, WebLink } from "./shell";
import { ErrorText } from "./forms";
import { ItemLink, NetworkIcon } from "./items";

export type Member = TeamMember & { ref: ItemRef | null };

export function MemberName({ member }: { member: Member }) {
	const { t } = useTexts();
	if (member.ref) return <ItemLink item={member.ref} />;
	const href = socialProfile(member);
	if (!href) return <>{member.handle ?? <>{t("team.email_pending")} · {member.id.slice(0, 5)}</>}</>;
	return <WebLink href={href}><NetworkIcon site={member.network === "github" ? "GitHub" : "X"} />{member.handle}</WebLink>;
}

function Fields({ member }: { member?: Member }) {
	return <>
		<CsrfField />
		<input type="hidden" name="intent" value="team" />
		{member && <input type="hidden" name="member" value={member.id} />}
	</>;
}

const NETWORK_LABELS = { site: "We Build Open", github: "GitHub", x: "X", email: null } as const;

/** One field for an account here, on GitHub or on X, or an email. The answer comes on the management page. */
export function InviteForm({ action, owner }: { action?: string; owner?: boolean }) {
	const { t } = useTexts();
	return (
		<form method="post" action={action} className="stack invite">
			<Fields />
			<div className="team-id">
				<div role="radiogroup" aria-label={t("team.network")}>
					{NETWORKS.map(network => {
						const label = NETWORK_LABELS[network] ?? t("team.email");
						return (
							<label key={network} title={label}>
								<input className="visually-hidden" type="radio" name="network" value={network}
									defaultChecked={network === "site"} aria-label={label} />
								<img src={network === "site" ? "/mark.svg" : `/providers/${network}.svg`} alt="" width="18" height="18" />
							</label>
						);
					})}
				</div>
				<input id="team-id" data-people={t("mention.pick")} aria-label={t("team.identifier")} autoComplete="off" autoCapitalize="none" spellCheck={false}
					name="identifier" required maxLength={254} placeholder={t("team.placeholder")} />
			</div>
			<div className="row">
				<select name="operation" aria-label={t("team.role")}>
					<option value="contributor">{t("team.credit")}</option>
					<option value="maintainer">{t("team.manage_private")}</option>
					{owner && <option value="owner">{t("team.owner_social")}</option>}
				</select>
				<button>{t("team.invite")}</button>
			</div>
			<details className="team-rights meta">
				<summary className="link-like">{t("team.rights")}</summary>
				<p>{t("team.hint")}</p>
			</details>
		</form>
	);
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
					{m.role !== "owner" && (m.ref?.verified || (m.handle && m.network !== "site")) && (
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
			<h3>{t("team.add")}</h3>
			<InviteForm owner />
		</details>
	);
}
