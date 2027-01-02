import { resolveTags } from "~/lib/wikidata.server";
import { joinTags, tagField } from "~/lib/http/tags";
import { TagField } from "~/components/tag-field";
import { data, redirect } from "react-router";
import { z } from "zod";
import { CommunityField, ErrorText, Field, LanguageField } from "~/components/forms";
import { ItemImage } from "~/components/item-image";
import { ItemHeading } from "~/components/item-tabs";
import { ExternalLink, ItemSeries, NetworkIcon, Tags } from "~/components/items";
import { Markdown, PageDescription } from "~/components/markdown";
import { CsrfField, TextToCopy, useTexts, WebLink } from "~/components/shell";
import { repositoryPath } from "~/lib/domain/mentions";
import { findSpace, isCommunity } from "~/lib/domain/spaces";
import { socialProfile } from "~/lib/domain/team";
import { parseHttpsUrl } from "~/lib/domain/urls";
import { RESOURCE_TYPES } from "~/lib/domain/types";
import { draftKind, readDraft, type DraftContent } from "~/lib/http/agent-drafts";
import { attempt, checkRate, joinPickedSpaces, parseForm, readForm, spaceNames, typedValues, type FormErrors } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { formatDate, languageName, t } from "~/lib/i18n/messages";
import { bothLangs, draftsPath, itemPath } from "~/lib/i18n/paths";
import { getServices, type Services } from "~/lib/services.server";
import { findLookAlikes } from "~/lib/views/addition";
import { lookupNames } from "~/lib/views/item-page";
import { pageInfo } from "~/lib/views/page";
import { fieldKey, itemRef } from "~/lib/views/present";
import { namesIn } from "~/lib/views/rich-text";
import type { Route } from "./+types/drafts";

async function access(services: Services, request: Request) {
	services.protectConversation();
	const inbox = services.user && await services.repository.draftInbox();
	if (!inbox) throw data(null, { status: 404 });
	const params = new URL(request.url).searchParams;
	const id = z.uuid().safeParse(params.get("id")).data;
	const draft = id && await services.repository.getDraft(id);
	if (params.has("id") && !draft) throw data(null, { status: 404 });
	return { inbox, draft: draft || null, edit: params.has("edit") };
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const services = getServices(context);
	const { repository, limits, config } = services;
	const { inbox, draft, edit } = await access(services, request);
	const lang = requestLang(request);
	const content = draft?.content;
	const texts = content ? [content.body, content.summary, content.already, content.todo] : [];
	const [rows, lookup, similar, spaces, refusals, projects] = await Promise.all([
		draft ? [] : repository.listDrafts(),
		lookupNames(repository, lang, texts),
		content && !edit ? findLookAlikes(repository, lang, {
			kind: content.isMissing ? "missing" : content.type === "project" ? "project" : "resource",
			title: content.title, url: content.url,
		}) : null,
		repository.spaces(),
		draft ? [] : repository.recentRefusals(),
		draft ? [] : repository.unassignedProjects(),
	]);
	return {
		page: pageInfo(lang, {
			title: t(lang, "drafts.title"), description: t(lang, "drafts.private"), noindex: true,
			alternates: bothLangs(other => draftsPath(other, draft?.id, edit)),
		}),
		projects: projects.map(project => itemRef(lang, project)),
		inbox, rows, refusals, draft, edit, limits, live: config.mode === "supabase",
		names: namesIn(texts).flatMap(name => {
			const ref = lookup(name);
			return ref ? [[name, ref] as const] : [];
		}),
		similar: similar ? [...similar.projects, ...similar.candidates.map(entry => entry.ref)] : [],
		// The draft names its communities in either language: show them in the reader's.
		communities: {
			known: spaces.filter(isCommunity).map(space => space.names[lang]),
			ids: Object.fromEntries(spaces.map(space => [space.names[lang], space.id])),
			typed: (content?.spaces ?? []).map(name => findSpace(spaces, name)?.names[lang] ?? name).join(", "),
		},
	};
}

const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");

export async function action({ request, context }: Route.ActionArgs) {
	const services = getServices(context);
	const { repository, session, limits } = services;
	const { inbox, draft, edit } = await access(services, request);
	const lang = requestLang(request);
	const form = await readForm(request, services);
	joinPickedSpaces(form);
	joinTags(form);
	const intent = form.get("intent");
	const fail = (errors: FormErrors) => data({ errors, values: typedValues(form), key: null }, { status: 400 });
	if (!draft && intent === "assign") {
		const parsed = parseForm(z.object({
			project: z.string().min(1, "error.choice"),
			spaces: spaceNames.refine(names => names.length > 0, "error.spaces.required"),
		}), form);
		if (parsed.errors) return fail(parsed.errors);
		const { project, spaces } = parsed.value;
		const result = await attempt(async () => {
			await checkRate(services, "edit");
			await repository.assignProject(project, spaces, lang);
		});
		if (result.error) return fail({ form: result.error });
		session.setFlash("project_assigned");
		return redirect(draftsPath(lang) + "#projects", 303);
	}
	if (!draft && services.config.mode === "supabase") {
		if (intent === "generate" && !inbox.accepting) {
			const key = hex(crypto.getRandomValues(new Uint8Array(32)));
			const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
			await repository.setDraftKey(hex(new Uint8Array(hash)));
			return data({ key, errors: {} as FormErrors, values: null });
		}
		if (intent === "revoke") {
			await repository.setDraftKey(null);
			return redirect(draftsPath(lang), 303);
		}
	}
	if (!draft) throw data(null, { status: 400 });
	const { id, revision, content } = draft;
	if (revision !== form.get("revision")) return fail({ form: { key: "error.draft.changed" } });
	if (!edit && intent === "reject") {
		const reason = String(form.get("reason") ?? "").trim();
		if (!reason || reason.length > 1000) return fail({ reason: { key: "error.draft.reason" } });
		const result = await attempt(() => repository.rejectDraft(id, revision, reason));
		if (result.error) return fail({ form: result.error });
		return redirect(draftsPath(lang) + "#refusals", 303);
	}
	if (!edit && intent === "remove-image" && draft.image_source) {
		const result = await attempt(() => repository.removeDraftImage(id, revision));
		if (result.error) return fail({ form: result.error });
		return redirect(draftsPath(lang, id), 303);
	}
	if (!content) throw data(null, { status: 400 });
	if (edit && intent === "save") {
		const parsed = readDraft(form, draftKind(content), limits);
		if (parsed.errors) return fail(parsed.errors);
		const details = await resolveTags(parsed.value.tags ?? [], content.tagDetails);
		if (!details) return fail({ tags: { key: "error.tags.unknown" } });
		parsed.value.tagDetails = details;
		const saved = await attempt(() => repository.saveDraft(id, revision, parsed.value));
		if (saved.error) return fail({ form: saved.error });
		return redirect(draftsPath(lang, id), 303);
	}
	if (!edit && intent === "approve") {
		let selection: Required<Pick<DraftContent, "tags" | "tagDetails">> | undefined;
		if (form.has("tags") && !content.isMissing) {
			const parsed = tagField(true).safeParse(form.get("tags"));
			if (!parsed.success) return fail({ tags: { key: "error.tags.unknown" } });
			const tagDetails = await resolveTags(parsed.data, content.tagDetails);
			if (!tagDetails) return fail({ tags: { key: "error.tags.unknown" } });
			selection = { tags: parsed.data, tagDetails };
		}
		const result = await attempt(async () => {
			await checkRate(services, "publish");
			return repository.approveDraft(id, revision, selection);
		});
		if (result.error) return fail({ form: result.error });
		session.setFlash("published");
		return redirect(itemPath(lang, result.value.slugs[lang]), 303);
	}
	throw data(null, { status: 400 });
}

function Editor({ item, revision, limits, communities, actionData }: {
	item: DraftContent; revision: string; limits: Services["limits"];
	communities: Route.ComponentProps["loaderData"]["communities"]; actionData: Route.ComponentProps["actionData"];
}) {
	const { t } = useTexts();
	const errors = actionData?.errors ?? {};
	const values = actionData?.values;
	const more = ["body", "already", "todo"] as const;
	const field = (name: "title" | "summary" | typeof more[number]) => {
		if (name === "todo" && draftKind(item) === "resource") return null;
		return <Field key={name} id={name} name={name} label={t(fieldKey(item, name))} defaultValue={values?.[name] ?? item[name]}
			error={errors[name]} required={name === "title" || name === "summary"}
			maxLength={limits[name === "already" || name === "todo" ? "listField" : name]}
			rows={name === "title" ? undefined : name === "body" ? 7 : 3} hint={name === "body" ? t("edit.body_hint") : null} />;
	};
	return <form method="post" className="draft-editor">
		<CsrfField />
		<input type="hidden" name="revision" value={revision} />
		<section className="draft-fields">
			<h2>{t("drafts.content")}</h2>
			{field("title")}
			{field("summary")}
			<details className="draft-disclosure draft-extra" open={more.some(name => errors[name] || values?.[name] || item[name]) || undefined}>
				<summary>{t("drafts.extra")}</summary>
				{more.map(field)}
			</details>
		</section>
		<section className="draft-fields">
			<h2>{t("drafts.details")}</h2>
			<div className="draft-owner-fields">
				<div className="field">
					<label htmlFor="ownerNetwork">{t("team.network")}</label>
					<select id="ownerNetwork" name="ownerNetwork" defaultValue={values?.ownerNetwork ?? item.ownerNetwork}>
						<option value="github">GitHub</option>
						<option value="x">X</option>
					</select>
					<ErrorText error={errors.ownerNetwork} />
				</div>
				<Field id="ownerHandle" name="ownerHandle" label={t("team.owner_social")} required
					defaultValue={values?.ownerHandle ?? item.ownerHandle} error={errors.ownerHandle} maxLength={40} />
			</div>
			{item.type !== "project" && <div className="field">
				<label htmlFor="type">{t("built.type")}</label>
				<select id="type" name="type" defaultValue={values?.type ?? item.type}>
					{RESOURCE_TYPES.map(type => <option key={type} value={type}>{t(`type.${type}`)}</option>)}
				</select>
				<ErrorText error={errors.type} />
			</div>}
			{!item.isMissing && <>
				<Field id="url" name="url" type="url" label={t("form.address")} required={item.type !== "project"}
					defaultValue={values?.url ?? item.url ?? ""} maxLength={limits.url} error={errors.url} />
				<Field id="license" name="license" label={t("form.license")}
					defaultValue={values?.license ?? item.license ?? ""} maxLength={limits.license} error={errors.license} />
			</>}
			{!item.isMissing && <TagField suggest={!values && !item.tags} data={values?.tagData ?? JSON.stringify(item.tagDetails ?? [])} value={values?.tags ?? item.tags?.join()} error={errors.tags} />}
			<CommunityField label={t("add.spaces")} known={communities.known} ids={communities.ids}
				value={values?.spaces ?? communities.typed} error={errors.spaces} />
			<LanguageField id="lang" value={values?.lang ?? item.lang} />
			<ErrorText error={errors.lang} />
		</section>
		<div className="draft-save">
			<button className="primary" name="intent" value="save">{t("edit.button")}</button>
		</div>
	</form>;
}

export default function Drafts({ loaderData, actionData }: Route.ComponentProps) {
	const { lang, t } = useTexts();
	const { page, draft, inbox, rows, edit, limits, names, similar } = loaderData;
	if (!draft) return <div className="draft-inbox">
		<h1>{page.title}</h1>
		<p className="meta">{t("drafts.intro")}</p>
		<h2>{t("drafts.pending")} <span className="meta">({rows.length})</span></h2>
		{rows.length ? <ul className="relations draft-list">{rows.map(row => <li key={row.id}>
			<div className="draft-name">
				<a href={draftsPath(lang, row.id)} className={row.isMissing ? "missing" : undefined} lang={row.lang}>{row.title}</a>
				<Tags type={row.type} missing={row.isMissing} />
			</div>
			<time className="meta" dateTime={row.created}>{formatDate(lang, row.created)}</time>
			<div className="draft-excerpt" lang={row.lang}><Markdown value={row.summary} /></div>
			<span className="meta draft-author">
				<NetworkIcon site={row.ownerNetwork === "github" ? "GitHub" : "X"} />@{row.ownerHandle}
			</span>
			{row.image_source && <img className="draft-thumb" loading="lazy" width="128" height="72" alt=""
				src={`/images/drafts/${row.id}/${row.revision}`} />}
		</li>)}</ul> : <p className="empty">{t("drafts.empty")}</p>}
		<section id="projects" aria-labelledby="projects-title">
			<h2 id="projects-title">{t("drafts.projects")} <span className="meta">({loaderData.projects.length})</span></h2>
			<ErrorText error={actionData?.errors.form} />
			{loaderData.projects.length > 0 && <form method="post" className="stack wide">
				<CsrfField />
				<fieldset aria-labelledby="projects-title">
					<ErrorText error={actionData?.errors.project} />
					{loaderData.projects.map(project => <div className="row" key={project.id}>
						<label className="choice">
							<input type="radio" name="project" value={project.id} required defaultChecked={actionData?.values?.project === project.id} />
							<span lang={project.titleLang ?? undefined}>{project.title}</span>
						</label>
						<a href={project.href} target="_blank" rel="noopener">
							{t("drafts.view_project")}<span className="visually-hidden"> {project.title}</span>
						</a>
					</div>)}
				</fieldset>
				<CommunityField label={t("nav.communities")} known={loaderData.communities.known} ids={loaderData.communities.ids}
					value={actionData?.values?.spaces} error={actionData?.errors.spaces} />
				<button name="intent" value="assign">{t("drafts.assign")}</button>
			</form>}
		</section>
		<section id="refusals">
			<h2>{t("drafts.history")}</h2>
			{loaderData.refusals.length ? loaderData.refusals.map(row => <details key={row.id} className="draft-disclosure">
				<summary>{row.title} <time className="meta" dateTime={row.rejected_at}>{formatDate(lang, row.rejected_at)}</time></summary>
				<div className="refusal-reason"><Markdown value={row.reason} /></div>
			</details>) : <p className="meta">{t("drafts.no_refusals")}</p>}
		</section>
		{loaderData.live && <details className="draft-disclosure draft-key" open={!!actionData?.key || undefined}>
			<summary>{t("drafts.key")}</summary>
			<p>{t("drafts.key_info")}</p>
			{actionData?.key && <TextToCopy event="draft-key" label={t("drafts.key")}>{actionData.key}</TextToCopy>}
			{inbox.accepting && <p className="meta">{t("drafts.active")}</p>}
			<form method="post">
				<CsrfField />
				<button name="intent" value={inbox.accepting ? "revoke" : "generate"}>
					{t(inbox.accepting ? "drafts.revoke" : "drafts.generate")}
				</button>
			</form>
		</details>}
	</div>;
	const { content: item, id, revision } = draft;
	const source = draft.image_source && parseHttpsUrl(draft.image_source);
	const stale = actionData?.errors.form?.key === "error.draft.changed";
	const owner = item && socialProfile({ network: item.ownerNetwork, handle: item.ownerHandle });
	const repo = item?.url && repositoryPath(item.url);
	const note = draft.review_note && <details className="draft-disclosure draft-note">
		<summary>{t("drafts.note")}</summary>
		<Markdown value={draft.review_note} names={[]} />
	</details>;
	return <div className="draft-review">
		<div className="draft-banner">
			<strong>{t("drafts.banner")}</strong>
			<span>{t("drafts.private")}</span>
			<a href={draftsPath(lang)}><span aria-hidden="true">← </span>{page.title}</a>
		</div>
		<ErrorText error={actionData?.errors.form} />
		{stale ? <a href={draftsPath(lang, id)}>{t("tabs.page")}</a> : item ? <>
			<ItemHeading item={{ id, title: item.title, titleLang: item.lang, type: item.type, missing: item.isMissing, href: draftsPath(lang, id) }} />
			{edit ? <>
				<a className="draft-back" href={draftsPath(lang, id)}>{t("drafts.back")}</a>
				{note}
				<Editor item={item} revision={revision} limits={limits} communities={loaderData.communities} actionData={actionData} />
			</> : <>
				<div className="draft-columns">
					<div className="item-text">
						{draft.image_source && <>
							<ItemImage id={id} version={revision} title={item.title} draft />
							<form method="post" className="row draft-image-actions">
								<CsrfField />
								<input type="hidden" name="revision" value={revision} />
								{source && <WebLink href={source}>{t("drafts.image_source")}</WebLink>}
								<button className="as-link" name="intent" value="remove-image">{t("image.remove")}</button>
							</form>
						</>}
						<PageDescription text={item} names={names} lang={item.lang} lead={item.title} />
						{(["already", "todo"] as const).map(name => item[name] && <section key={name}>
							<h2>{t(fieldKey(item, name))}</h2>
							<Markdown list value={item[name]} names={names} lang={item.lang} />
						</section>)}
						{similar.length > 0 && <p className="meta">{t("add.check.found")} <ItemSeries items={similar} /></p>}
						{note}
					</div>
					<aside>
						<table className={`facts tone-${item.isMissing ? "missing" : item.type}`}><tbody>
							{owner && <tr><th scope="row">{t("team.owner")}</th><td>
								<WebLink href={owner}><NetworkIcon site={item.ownerNetwork === "github" ? "GitHub" : "X"} />@{item.ownerHandle}</WebLink>
							</td></tr>}
							{item.url && <tr><th scope="row">{t(repo ? "facts.repository" : "form.address")}</th><td>
								{repo ? <WebLink href={item.url} title={t("item.open_repository")}>{repo.split("/").at(-1)}</WebLink> : <ExternalLink href={item.url} />}
							</td></tr>}
							{item.license && <tr><th scope="row">{t("facts.license")}</th><td>{item.license}</td></tr>}
							{item.spaces.length > 0 && <tr><th scope="row">{t("nav.communities")}</th><td>{loaderData.communities.typed}</td></tr>}
							<tr><th scope="row">{t("form.language")}</th><td>{languageName(lang, item.lang)}</td></tr>
						</tbody></table>
						<p className="meta">{t("drafts.maintainer")}</p>
					</aside>
				</div>
			</>}
		</> : <><h1>{t("drafts.invalid")}</h1>{note}</>}
		{!edit && !stale && <div className="draft-actions">
			{item && <form method="post" className="draft-approve">
				<CsrfField />
				<input type="hidden" name="revision" value={revision} />
				{!item.isMissing && <TagField suggest={!item.tags && !actionData?.values?.tags && !actionData?.values?.tagPicker}
					topics={item.title + " " + item.summary} error={actionData?.errors.tags}
					value={actionData?.values?.tags ?? item.tags?.join()} data={actionData?.values?.tagData ?? JSON.stringify(item.tagDetails ?? [])} />}
				<a className="button" href={draftsPath(lang, id, true)}>{t("tabs.edit")}</a>
				<button className="primary" name="intent" value="approve">{t("drafts.approve")}</button>
			</form>}
			<details className="draft-disclosure draft-reject" open={!!actionData?.errors.reason || !item || undefined}>
				<summary>{t("drafts.reject")}</summary>
				<form method="post" className="stack wide">
					<CsrfField />
					<input type="hidden" name="revision" value={revision} />
					<Field id="reason" name="reason" label={t("drafts.reason")} hint={t("drafts.reason_hint")}
						defaultValue={actionData?.values?.reason ?? ""} required maxLength={1000} rows={3} error={actionData?.errors.reason} />
					<button name="intent" value="reject">{t("drafts.confirm_reject")}</button>
				</form>
			</details>
		</div>}
	</div>;
}
