import { data, redirect } from "react-router";
import { z } from "zod";
import { ItemList } from "~/components/items";
import { CsrfField, TextToCopy, TopicLabel, useShell, useTexts } from "~/components/shell";
import { Share } from "~/components/share";
import { CommunityManager, type CommunityManagement } from "~/components/community-manager";
import { cleanBackdrop } from "~/lib/domain/backdrop";
import { DomainError } from "~/lib/domain/errors";
import { LIMITS } from "~/lib/domain/limits";
import { isCommunity } from "~/lib/domain/spaces";
import { stageOf } from "~/lib/domain/stages";
import { isResource } from "~/lib/domain/types";
import { slugify } from "~/lib/domain/text";
import { attempt, checkRate, type FormErrors, line, parseForm, readIllustratedForm, typedValues } from "~/lib/http/forms";
import { ErrorText } from "~/components/forms";
import { visitorLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { bothLangs, communityAddresses, communityPath, feedPath, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { writingMessage } from "~/lib/views/plain-text";
import { collection, pageInfo } from "~/lib/views/page";
import { listEntry } from "~/lib/views/present";
import { openRequests, saysWhere } from "~/lib/views/seeking";
import type { Route } from "./+types/space";

const INTENTS = ["join", "leave", "delete", "describe", "backdrop", "unpaint", "name", "unname", "step_down", "leave_out"];

/** How many pages the search results name after the community. */
const NAMED = 4;

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const lang = visitorLang(request);
	const url = new URL(request.url);
	const { repository, origin, limits, user } = getServices(context);
	const typed = params.space.toLowerCase();
	const slug = slugify(typed);
	const space = await repository.findSpace(typed) ?? (slug && slug !== typed ? await repository.findSpace(slug) : null);
	if (!space) throw data(null, { status: 404 });
	// Language preferences never change the shared address.
	const communitySlug = Object.values(space.slugs).includes(typed) ? typed : slug;
	const path = communityPath(communitySlug);
	if (url.pathname !== path) throw redirect(path + url.search, 301);
	const languages = communityAddresses(communitySlug);
	const canonical = url.searchParams.get("lang") === "fr" ? languages.fr : path;
	// The language switch leads to the other language, whatever this address asked for.
	url.searchParams.delete("lang");

	const [items, mine, joined] = await Promise.all([
		repository.listItems({ space: space.id }), user ? repository.spacesOf(user.id) : ([] as string[]),
		space.canManage ? repository.membersOf(space.id) : [],
	]);
	const people = space.canName ? await repository.profiles(joined.map(({ id }) => id)) : null;
	const name = space.names[lang];
	const sentence = space.summaries?.[lang];
	const active = isCommunity(space);
	const sections = [
		{ key: "missing", kind: "missing", entries: items.filter(item => stageOf(item) === "request") },
		// A group build starts as a request, so nothing is published from here.
		{ key: "builds", kind: null, entries: items.filter(item => stageOf(item) === "build") },
		{ key: "projects", kind: "project", entries: items.filter(item => !item.isMissing && item.type === "project") },
		{ key: "resources", kind: "resource", entries: items.filter(item => !item.isMissing && isResource(item.type)) },
		{ key: "standards", kind: "standard", entries: items.filter(item => item.type === "standard") },
	] as const;
	const pages = sections.flatMap(section => section.entries.map(item => listEntry(lang, item).ref));
	return {
		page: pageInfo(lang, {
			title: name, headTitle: t(lang, "space.head", { name }), crumbs: [...(active ? [{ label: t(lang, "nav.communities"), href: pagePath(lang, "communities") }] : []), { label: name }],
			description: `${sentence ?? t(lang, active ? "space.intro" : "topic.intro", { name })} ${pages.slice(0, NAMED).map(({ title }) => title).join(", ")}`,
			jsonLd: collection(origin, name, pages),
			shareImage: { path: `/images/share/${lang}?community=${encodeURIComponent(communitySlug)}&v=8`, alt: name },
			canonical, languages, communitySlug, text: `${path}.md?lang=${lang}`, feed: feedPath(lang, communitySlug),
			alternates: bothLangs((other) => pagePath(other, "communities") + path + url.search),
		}),
		backdrop: space.backdrop ? `/images/communities/${encodeURIComponent(space.id)}/${space.backdrop}` : null,
		management: space.canManage ? {
			sentences: { fr: space.summaries?.fr ?? "", en: space.summaries?.en ?? "" },
			backdrop: space.backdrop ?? null, canPaint: !!repository.backdrops.save, isHelper: joined.some(({ id, admin }) => admin && id === user?.id),
			members: people && joined.flatMap(({ id, admin }) => people.get(id)?.name ? [{ id, admin, name: people.get(id)?.name ?? "" }] : []),
			pages,
		} satisfies CommunityManagement : null,
		id: space.id, active, name, sentence, path, isMember: mine.includes(space.id), canDelete: space.canDelete,
		requests: await openRequests(repository, lang, items), contribute: items.filter((item) => item.type === "project" && saysWhere(item)).map((item) => item.id),
		writing: writingMessage(lang, "project", origin, limits, name),
		sections: sections.filter(section => section.entries.length || section.key === "missing" || section.key === "projects" || section.key === "resources")
			.map(({ key, kind, entries }) => ({ key, kind, entries: entries.map(item => listEntry(lang, item)) })),
	};
}

export async function action({ request, params, context }: Route.ActionArgs) {
	const services = getServices(context);
	const { repository, session, user } = services;
	const form = await readIllustratedForm(request, services, LIMITS.backdropBytes);
	const space = await repository.findSpace(slugify(params.space));
	const intent = String(form.get("intent"));
	if (!space || !INTENTS.includes(intent)) throw data(null, { status: 404 });
	const lang = visitorLang(request);
	const here = communityPath(space.slugs[lang]);
	if (!user) throw redirect(pagePath(lang, "signIn", { next: pagePath(lang, "communities") + here }), 303);
	const refuse = (errors: FormErrors) => data({ intent, errors, values: typedValues(form) }, { status: 400 });
	if (intent !== "join" && intent !== "leave" && intent !== "delete") {
		if (!space.canManage) throw data(null, { status: 403 });
		const member = String(form.get("member") ?? "");
		const page = String(form.get("page") ?? "");
		const previous = z.uuid().safeParse(form.get("previous")).data ?? null;
		const sentence = intent === "describe" ? parseForm(z.object({ fr: line(LIMITS.sentence), en: line(LIMITS.sentence) }), form) : null;
		if (sentence?.errors) return refuse(sentence.errors);
		const result = await attempt(async () => {
			await checkRate(services, "edit");
			if (sentence) return repository.describeSpace(space.id, sentence.value);
			if (intent === "name" || intent === "unname") return repository.nameSpaceAdmin(space.id, member, intent === "name");
			if (intent === "step_down") return repository.nameSpaceAdmin(space.id, user.id, false);
			if (intent === "leave_out") return repository.leaveOut(space.id, page);
			const file = form.get("backdrop");
			if (intent === "backdrop" && !(file instanceof File && file.size)) throw new DomainError("error.backdrop");
			await repository.backdrops.save?.(space.id, previous, file instanceof File ? cleanBackdrop(new Uint8Array(await file.arrayBuffer())) : null);
		});
		if (result.error) return refuse({ form: result.error });
		session.setFlash(intent === "backdrop" || intent === "unpaint" ? "backdrop_changed" : "space_changed");
		return redirect(here, 303);
	}
	if (intent === "delete") {
		if (!space.canDelete) throw data(null, { status: 403 });
		if (form.get("sure") !== "yes") return refuse({ form: { key: "error.delete.unsure" } });
		const result = await attempt(async () => {
			await checkRate(services, "edit");
			await repository.deleteSpace(space.id);
		});
		if (result.error) return refuse({ form: result.error });
		session.setFlash("space_deleted");
		return redirect(pagePath(lang, "communities"), 303);
	}
	const result = await attempt(async () => {
		await checkRate(services, "link");
		await repository.join(space.id, intent === "join");
	});
	if (result.error) return refuse({ form: result.error });
	session.setFlash(intent === "join" ? "member" : "left");
	return redirect(here, 303);
}

function Membership({ isMember, next }: { isMember: boolean; next: string }) {
	const { lang, t } = useTexts();
	if (!useShell()?.user) {
		return <p className="membership"><a className="button primary" href={pagePath(lang, "signIn", { next })}>{t("space.join")}</a></p>;
	}
	return (
		<form method="post" className="membership">
			<CsrfField />
			<input type="hidden" name="intent" value={isMember ? "leave" : "join"} />
			{isMember
				? <p>{t("space.member")} <button className="as-link">{t("space.leave")}</button></p>
				: <button className="primary">{t("space.join")}</button>}
		</form>
	);
}

export default function Space({ loaderData, actionData }: Route.ComponentProps) {
	const { lang, t } = useTexts();
	const { id, active, page, name, sentence, path, sections, writing, isMember, requests, contribute, backdrop, management } = loaderData;
	const intent = actionData?.intent;
	const failed = actionData && intent !== "join" && intent !== "leave" && intent !== "delete" ? actionData : undefined;
	return (
		<div className="community-page">
			<header className={backdrop ? "with-backdrop" : undefined}>
				{backdrop && <div className="backdrop"><img src={backdrop} alt="" /></div>}
				<div className="community-intro">
					<h1 className="sentence">{active ? <bdi className="community-name">{name}</bdi> : <TopicLabel id={id} name={name} />}</h1>
					{sentence && <p className="lead">{sentence}</p>}
					{!failed && <ErrorText error={actionData?.errors.form} />}
					{/* One joins a community. A topic is not one yet. */}
					{(active || isMember) && <Membership isMember={isMember} next={pagePath(lang, "communities") + path} />}
					<div className="actions-row community-actions">
						<Share path={path} text={active ? t("share.text.community", { title: name }) : t("topic.intro", { name })} />
						<details className="fill-in community-writing">
							<summary>{t("writing.title")}</summary>
							<TextToCopy>{writing}</TextToCopy>
						</details>
					</div>
				</div>
			</header>
			{sections.map(({ key, kind, entries }) => (
				<section key={key} aria-labelledby={key}>
					<div className="section-head">
						<h2 id={key}>{t(`nav.${key}`)} <span className="meta">{entries.length}</span></h2>
						{kind && <a href={pagePath(lang, "add", { kind, community: name })}>
							{t(kind === "project" ? "space.add_project" : `add.link.${kind}`)}
						</a>}
					</div>
					<ItemList listed entries={entries} requests={requests} contribute={contribute} empty={t(`list.empty.${key}`)} />
				</section>
			))}
			<p className="follow"><a href={page.feed}>{t("feed.link")}</a></p>
			{management && <CommunityManager management={management} failed={failed} />}
			{loaderData.canDelete && <details className="delete-page" open={intent === "delete"}>
				<summary>{t("space.delete")}</summary>
				<p>{t("space.delete_text")}</p>
				<form method="post" className="stack">
					<CsrfField />
					<input type="hidden" name="intent" value="delete" />
					<label className="choice">
						<input type="checkbox" name="sure" value="yes" required />
						<span>{t("space.delete_sure")}</span>
					</label>
					<button>{t("space.delete_button")}</button>
				</form>
			</details>}
		</div>
	);
}
