import { ErrorText } from "~/components/forms";
import { ItemLink } from "~/components/items";
import { invitationRows } from "~/lib/domain/team";
import { attempt, readForm } from "~/lib/http/forms";
import { itemRef } from "~/lib/views/present";
import { data, redirect } from "react-router";
import { RevisionList } from "~/components/revisions";
import { CsrfField, useTexts } from "~/components/shell";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { bothLangs, draftsPath, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { pageInfo } from "~/lib/views/page";
import { revisionViews } from "~/lib/views/revisions";
import type { Route } from "./+types/news";

const SHOWN = 50;

/** What others did around one's pages. Opening it is reading it. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, user } = getServices(context);
	if (!user) throw redirect(pagePath(lang, "signIn", { next: pagePath(lang, "news") }));
	const [revisions, invites, inbox] = await Promise.all([
		repository.news(SHOWN).then(rows => revisionViews(repository, lang, rows)), repository.invitations(), repository.draftInbox(),
	]);
	const pages = await repository.getItems(invites.map(i => i.page));
	await repository.markNewsRead();
	return {
		page: pageInfo(lang, {
			title: t(lang, "nav.news"), description: t(lang, "news.intro"),
			alternates: bothLangs((other) => pagePath(other, "news")), noindex: true,
		}),
		invitations: invites.flatMap(invite => {
			const item = pages.get(invite.page);
			return item ? [{ ...invite, ref: itemRef(lang,item) }] : [];
		}),
		revisions, inbox,
	};
}

export async function action({ request, context }: Route.ActionArgs) {
	const services = getServices(context);
	const form = await readForm(request, services);
	const invitation = invitationRows.element.safeParse({
		id: form.get("id"), page: form.get("page"), role: form.get("role"), visible: form.get("visible") === "true",
	});
	if (!invitation.success || !services.user) throw data(null, { status: 400 });
	const answer = await attempt(() => services.repository.answerTeam(invitation.data, form.get("answer") === "accept"));
	return answer.error ? data({ error: answer.error }, { status: 400 }) : redirect(pagePath(requestLang(request), "news"), 303);
}

export default function News({ loaderData, actionData }: Route.ComponentProps) {
	const { lang, t } = useTexts();
	const { page, revisions, invitations } = loaderData;
	return (
		<>
			<h1>{page.title}</h1>
			{loaderData.inbox && <p><a className="button" href={draftsPath(lang)}>
				{t("drafts.title")} ({loaderData.inbox.count})
			</a></p>}
			<ErrorText error={actionData?.error} />
			{invitations.length > 0 && <section>
				<h2>{t("team.invites")}</h2>
				{invitations.map(invite => <form method="post" className="team-member" key={invite.id}>
					<CsrfField />
					<input type="hidden" name="id" value={invite.id} />
					<input type="hidden" name="page" value={invite.page} />
					<input type="hidden" name="role" value={invite.role} />
					<input type="hidden" name="visible" value={String(invite.visible)} />
					<div><ItemLink item={invite.ref} />
						<div className="meta">{t(`team.${invite.role}`)} · {t(invite.visible ? "team.visible" : "team.hidden")}</div>
					</div>
					<div className="row">
						<button name="answer" value="accept">{t("team.accept")}</button>
						<button name="answer" value="decline">{t("team.decline")}</button>
					</div>
				</form>)}
			</section>}
			{revisions.length > 0 ? <RevisionList revisions={revisions} /> : !invitations.length && (
				<p className="empty">{t("news.none")} {t("news.join")} <a href={pagePath(lang, "communities")}>{t("news.see_communities")}</a></p>
			)}
		</>
	);
}
