import { data, redirect } from "react-router";
import { z } from "zod";
import { CommunityField, ErrorText, Field, LanguageField } from "~/components/forms";
import { ItemImage } from "~/components/item-image";
import { ItemHeading } from "~/components/item-tabs";
import { ExternalLink, ItemSeries, Tags } from "~/components/items";
import { Markdown } from "~/components/markdown";
import { CsrfField, TextToCopy, useTexts } from "~/components/shell";
import { findSpace } from "~/lib/domain/spaces";
import { socialProfile } from "~/lib/domain/team";
import { parseHttpsUrl } from "~/lib/domain/urls";
import { RESOURCE_TYPES } from "~/lib/domain/types";
import { draftKind, readDraft, type DraftContent } from "~/lib/http/agent-drafts";
import { attempt, checkRate, joinPickedSpaces, readForm, typedValues, type FormErrors } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { formatDate, languageName, t } from "~/lib/i18n/messages";
import { bothLangs, draftsPath, itemPath } from "~/lib/i18n/paths";
import { getServices, type Services } from "~/lib/services.server";
import { findLookAlikes } from "~/lib/views/addition";
import { lookupNames } from "~/lib/views/item-page";
import { pageInfo } from "~/lib/views/page";
import { fieldKey } from "~/lib/views/present";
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
	const [rows, lookup, similar, spaces, refusals] = await Promise.all([
		draft ? [] : repository.listDrafts(),
		lookupNames(repository, lang, texts),
		content && !edit ? findLookAlikes(repository, lang, {
			kind: content.isMissing ? "missing" : content.type === "project" ? "project" : "resource",
			title: content.title, url: content.url,
		}) : null,
		content ? repository.spaces() : [],
		draft ? [] : repository.recentRefusals(),
	]);
	return {
		page: pageInfo(lang, {
			title: t(lang, "drafts.title"), description: t(lang, "drafts.private"), noindex: true,
			alternates: bothLangs(other => draftsPath(other, draft?.id, edit)),
		}),
		inbox, rows, refusals, draft, edit, limits, live: config.mode === "supabase",
		names: namesIn(texts).flatMap(name => {
			const ref = lookup(name);
			return ref ? [[name, ref] as const] : [];
		}),
		similar: similar ? [...similar.projects, ...similar.candidates.map(entry => entry.ref)] : [],
		// The draft names its communities in either language: show them in the reader's.
		communities: {
			known: spaces.map(space => space.names[lang]),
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
	const intent = form.get("intent");
	const fail = (errors: FormErrors) => data({ errors, values: typedValues(form), key: null }, { status: 400 });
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
		const saved = await attempt(() => repository.saveDraft(id, revision, parsed.value));
		if (saved.error) return fail({ form: saved.error });
		return redirect(draftsPath(lang, id), 303);
	}
	if (!edit && intent === "approve") {
		const result = await attempt(async () => {
			await checkRate(services, "publish");
			return repository.approveDraft(id, revision);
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
	const fields = ["title", "summary", "body", "already", "todo"] as const;
	return <form method="post" className="stack wide">
		<CsrfField />
		<input type="hidden" name="revision" value={revision} />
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
		{fields.map(name => name === "todo" && draftKind(item) === "resource" ? null :
			<Field key={name} id={name} name={name} label={t(fieldKey(item, name))} defaultValue={values?.[name] ?? item[name]}
				error={errors[name]} required={name === "title" || name === "summary"}
				maxLength={limits[name === "already" || name === "todo" ? "listField" : name]}
				rows={name === "title" ? undefined : name === "body" ? 7 : 3} hint={name === "body" ? t("edit.body_hint") : null} />)}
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
		<CommunityField label={t("add.spaces")} known={communities.known} ids={communities.ids}
			value={values?.spaces ?? communities.typed} error={errors.spaces} />
		<LanguageField id="lang" value={values?.lang ?? item.lang} />
		<ErrorText error={errors.lang} />
		<button className="primary" name="intent" value="save">{t("edit.button")}</button>
	</form>;
}

export default function Drafts({ loaderData, actionData }: Route.ComponentProps) {
	const { lang, t } = useTexts();
	const { page, draft, inbox, rows, edit, limits, names, similar } = loaderData;
	if (!draft) return <>
		<h1>{page.title}</h1>
		{rows.length ? <ul className="relations">{rows.map(row => <li key={row.id}>
			<a href={draftsPath(lang, row.id)} className={row.isMissing ? "missing" : undefined}>{row.title}</a>
			<Tags type={row.type} missing={row.isMissing} />{" "}
			<span className="meta">{row.ownerNetwork === "github" ? "GitHub" : "X"} @{row.ownerHandle}</span>{" "}
			<time className="meta" dateTime={row.created}>{formatDate(lang, row.created)}</time>
		</li>)}</ul> : <p className="empty">{t("drafts.empty")}</p>}
		<section id="refusals">
			<h2>{t("drafts.history")}</h2>
			{loaderData.refusals.length ? loaderData.refusals.map(row => <details key={row.id} className="fill-in">
				<summary>{row.title} · <time dateTime={row.rejected_at}>{formatDate(lang, row.rejected_at)}</time></summary>
				<div className="refusal-reason"><Markdown value={row.reason} /></div>
			</details>) : <p className="meta">{t("drafts.no_refusals")}</p>}
		</section>
		{loaderData.live && <section>
			<h2>{t("drafts.key")}</h2>
			<p>{t("drafts.key_info")}</p>
			{actionData?.key && <TextToCopy event="draft-key" label={t("drafts.key")}>{actionData.key}</TextToCopy>}
			{inbox.accepting && <p className="meta">{t("drafts.active")}</p>}
			<form method="post">
				<CsrfField />
				<button name="intent" value={inbox.accepting ? "revoke" : "generate"}>
					{t(inbox.accepting ? "drafts.revoke" : "drafts.generate")}
				</button>
			</form>
		</section>}
	</>;
	const { content: item, id, revision } = draft;
	const source = draft.image_source && parseHttpsUrl(draft.image_source);
	const stale = actionData?.errors.form?.key === "error.draft.changed";
	return <>
		<div className="draft-banner row">
			<strong>{t("drafts.banner")}</strong> <span>{t("drafts.private")}</span>
			<a href={draftsPath(lang)}>{page.title}</a>
		</div>
		{draft.review_note && <details className="fill-in">
			<summary>{t("drafts.note")}</summary>
			<Markdown value={draft.review_note} names={[]} />
		</details>}
		<ErrorText error={actionData?.errors.form} />
		{stale ? <a href={draftsPath(lang, id)}>{t("tabs.page")}</a> : item ? <>
			<ItemHeading item={{ id, title: item.title, titleLang: item.lang, type: item.type, missing: item.isMissing, href: draftsPath(lang, id) }} />
			{edit ? <>
				<p><a href={draftsPath(lang, id)}>{t("tabs.page")}</a></p>
				<Editor item={item} revision={revision} limits={limits} communities={loaderData.communities} actionData={actionData} />
			</> : <>
				<form method="post" className="row">
					<CsrfField />
					<input type="hidden" name="revision" value={revision} />
					<a className="button" href={draftsPath(lang, id, true)}>{t("tabs.edit")}</a>
					<span>{t("team.owner")} <a href={socialProfile({ network: item.ownerNetwork, handle: item.ownerHandle }) ?? undefined}
						rel="noreferrer">{item.ownerNetwork === "github" ? "GitHub" : "X"} @{item.ownerHandle}</a></span>
					<span className="meta">{t("drafts.maintainer")}</span>
					<button className="primary" name="intent" value="approve">{t("drafts.approve")}</button>
				</form>
				<a href="#reject-draft">{t("drafts.reject")}</a>
				{similar.length > 0 && <p>{t("add.check.found")} <ItemSeries items={similar} /></p>}
				<div className="item">
					<div className="item-text">
						{draft.image_source && <>
							<ItemImage id={id} version={revision} title={item.title} draft />
							<form method="post" className="row">
								<CsrfField />
								<input type="hidden" name="revision" value={revision} />
								{source && <a rel="noreferrer" href={source}>{t("drafts.image_source")}</a>}
								<button name="intent" value="remove-image">{t("image.remove")}</button>
							</form>
						</>}
						{item.body && <div className="meta" lang={item.lang}><Markdown value={item.summary} names={names} /></div>}
						<Markdown value={item.body || item.summary} names={names} lang={item.lang} lead={item.title} />
						{(["already", "todo"] as const).map(name => item[name] && <section key={name}>
							<h2>{t(fieldKey(item, name))}</h2>
							<Markdown list value={item[name]} names={names} lang={item.lang} />
						</section>)}
					</div>
					<table className={`facts tone-${item.isMissing ? "missing" : item.type}`}><tbody>
						{item.url && <tr><th scope="row">{t("form.address")}</th><td><ExternalLink href={item.url} /></td></tr>}
						{item.license && <tr><th scope="row">{t("facts.license")}</th><td>{item.license}</td></tr>}
						{item.spaces.length > 0 && <tr><th scope="row">{t("nav.communities")}</th><td>{loaderData.communities.typed}</td></tr>}
						<tr><th scope="row">{t("form.language")}</th><td>{languageName(lang, item.lang)}</td></tr>
					</tbody></table>
				</div>
			</>}
		</> : <h1>{t("drafts.invalid")}</h1>}
		{!edit && !stale && <section id="reject-draft">
			<h2>{t("drafts.reject")}</h2>
			<form method="post" className="stack wide">
				<CsrfField />
				<input type="hidden" name="revision" value={revision} />
				<Field id="reason" name="reason" label={t("drafts.reason")} hint={t("drafts.reason_hint")}
					defaultValue={actionData?.values?.reason ?? ""} required maxLength={1000} rows={3} error={actionData?.errors.reason} />
				<button name="intent" value="reject">{t("drafts.confirm_reject")}</button>
			</form>
		</section>}
	</>;
}
