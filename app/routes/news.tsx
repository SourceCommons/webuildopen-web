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
import { draftsPath, pagePath, promptPath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { pageInfo } from "~/lib/views/page";
import { revisionViews } from "~/lib/views/revisions";
import type { Route } from "./+types/news";

const SHOWN = 50;

/** What others did around one's pages. Opening it is reading it. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, user } = getServices(context);
	if (!user) throw redirect(pagePath("signIn", { next: pagePath("news") }));
	const [revisions, invites, inbox, notices, rated] = await Promise.all([
		repository.news(SHOWN).then(rows => revisionViews(repository, lang, rows)), repository.invitations(), repository.draftInbox(), repository.experts.news(), repository.ratings.news(),
	]);
	const pages = await repository.getItems([...invites.map(i => i.page), ...notices.map(n => n.build), ...rated.flatMap(({ work }) => work ?? [])]);
	await repository.markNewsRead();
	return {
		page: pageInfo(lang, {
			title: t(lang, "nav.news"), description: t(lang, "news.intro"),
			path: pagePath("news"), noindex: true,
		}),
		invitations: invites.flatMap(invite => {
			const item = pages.get(invite.page);
			return item ? [{ ...invite, ref: itemRef(lang,item) }] : [];
		}),
		notices: notices.flatMap(notice => {
			const build = pages.get(notice.build);
			if (!build) return [];
			const ref = itemRef(lang,build);
			return [{ id:notice.entry, stamp:notice.stamp,
				href:ref.href + "/experts/" + (notice.pending ? "review" : notice.entry),
				label:t(lang, "expert.notice", { name:notice.author_name, title:ref.title }) }];
		}).concat(rated.flatMap(({ id, by_name, stamp, prompt, title, work }) => {
			const item = work ? pages.get(work) : undefined;
			const ref = item && itemRef(lang, item);
			if (!prompt && !ref) return [];
			return [{ id, stamp, href: `${ref?.href ?? promptPath(prompt ?? "")}#rating-${id}`,
				label: t(lang, "rate.notice", { name: by_name, title: ref?.title ?? title }) }];
		})).toSorted((a, b) => b.stamp.localeCompare(a.stamp)),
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
	return answer.error ? data({ error: answer.error }, { status: 400 }) : redirect(pagePath("news"), 303);
}

export default function News({ loaderData, actionData }: Route.ComponentProps) {
	const { t, date } = useTexts();
	const { page, revisions, invitations } = loaderData;
	return (
		<>
			<h1>{page.title}</h1>
			{loaderData.inbox && <p><a className="button" href={draftsPath()}>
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
			{loaderData.notices.length > 0 && <ul className="relations">{loaderData.notices.map(n => <li key={n.id}>
				<a href={n.href}>{n.label}</a>{" "}<time className="meta" dateTime={n.stamp}>{date(n.stamp)}</time>
			</li>)}</ul>}
			{revisions.length > 0 ? <RevisionList revisions={revisions} /> : !invitations.length && !loaderData.notices.length && (
				<p className="empty">{t("news.none")}</p>
			)}
		</>
	);
}
