import { translateExpertPage, translateForm, translateReplies } from "~/lib/translator/experts";
import { dependsOn, operators, type Rule } from "~/lib/domain/expert-logic";
import { data, redirect } from "react-router";
import { z } from "zod";
import { Responses, ReviewQueue, Signature, Statistics } from "~/components/experts";
import { ErrorText } from "~/components/forms";
import { ItemLink } from "~/components/items";
import { AnswerFields, Criteria } from "~/components/expert-fields";
import { EXPERT_INTEGRITY } from "~/lib/http/security";
import { Questionnaire, QuestionnaireEditor } from "~/components/questionnaire";
import { CsrfField, useShell, useTexts } from "~/components/shell";
import { DomainError } from "~/lib/domain/errors";
import {
	answerSchema, choices, initialQuestion, parseSettings, readAnswers, submission, type Settings,
} from "~/lib/domain/experts";
import { checkRate, readIllustratedForm, typedValues } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { itemPath, pagePath } from "~/lib/i18n/paths";
import { resizePhoto } from "~/lib/photos/resize";
import { getServices } from "~/lib/services.server";
import { requireItem } from "~/lib/views/item-page";
import { pageInfo } from "~/lib/views/page";
import { itemRef } from "~/lib/views/present";
import type { Route } from "./+types/experts";

function invitation(request: Request, origin: string, title: string, here: string) {
	const language = requestLang(request);
	const path = here + "/experts/write" + (language === "fr" ? "?lang=fr" : "");
	const link = "[" + t(language, "expert.write") + "](" + path + ")";
	return {
		language,
		message: t(language, "expert.invite_message", { title, link }),
		copy: t(language, "expert.invite_message", { title, link: origin + path }),
	};
}

const tabs = ["questionnaire","review","stats"] as const;

async function access({ request, params, context }: Route.LoaderArgs | Route.ActionArgs) {
	const services = getServices(context);
	services.protectConversation();
	const { user, repository } = services;
	const build = await requireItem(repository, request, params.slug);
	if (build.type !== "build") throw data(null, { status: 404 });
	const view = params.view;
	const manage = tabs.some(tab => tab === view);
	const here = itemPath(build.slugs.en);
	const path = here + "/experts/" + view;
	if (manage && !user) throw redirect(pagePath("signIn", { next: path }));
	if (manage && !build.canManage) throw data(null, { status: 403 });
	const mode = manage ? "manage" : view === "write" ? "write" : view === "results" ? "stats" : "public";
	const content = await repository.experts.read(build.id, mode);
	return { build, services, here, path, view, manage, content };
}

export async function loader(args: Route.LoaderArgs) {
	const { build, services, here, path, view, manage, content:raw } = await access(args);
	const { session, images, user } = services;
	const lang = requestLang(args.request);
	const content = await translateExpertPage(services.expertEngine,raw,lang,build.text.lang==="fr" ? "fr" : "en",view);
	let displayed = content.settings;
	if (view === "questionnaire") {
		const people = content.settings.targets.people ?? [];
		const profiles = await services.repository.getItems(people.filter(p => p.network === "site").map(p => p.identifier));
		// Keep the verified page ID in storage, including in the cookie-backed demo.
		displayed = { ...content.settings, targets:{...content.settings.targets, people: people.map(p => {
			if (p.network !== "site") return p;
			const page = profiles.get(p.identifier);
			return { ...p, identifier:page ? "@" + page.slugs.fr : "" };
		}) } };
	}
	const opinion = content.opinions.find(one => one.id === view && one.state === "published");
	if (!manage && view !== "write" && !opinion && !(view === "results" && content.settings.publish)) throw data(null, { status: 404 });
	const title = opinion?.name ?? t(lang, view === "results" ? "expert.stats" : view === "write" ? "expert.write" : "expert.title");
	const draft = view === "write" ? session.draft(new URL(args.request.url).searchParams.get("draft")) : null;
	const saved = draft?.kind === "expert:" + build.id && draft.version === content.settings.version ? draft : null;
	return {
		page: pageInfo(lang, { title, path, description: title, noindex: !opinion }),
		here, path, view, manage, build: itemRef(lang, build), content:{ ...content, settings:displayed }, opinion,
		invite: invitation(args.request, services.origin, itemRef(lang, build).title, here).copy,
		saved, responses: saved?.responses ? answerSchema.parse(JSON.parse(saved.responses)) : {},
		photos: !!images && !!user,
	};
}

export async function action(args: Route.ActionArgs) {
	const { build, services, view, path, here, content, manage } = await access(args);
	const { repository, session, user, images } = services;
	const form = await readIllustratedForm(args.request, services);
	const command = String(form.get("action"));
	const config = content.settings;
	const draft = view === "write" ? readAnswers(form, config.questions) : {};
	let editor: Settings | undefined;
	try {
		if (view === "write") {
			if (!content.allowed) throw new DomainError("expert.restricted");
			if (form.get("version") !== config.version) throw new DomainError("expert.changed");
			if (command==="refresh") return {editor,values:typedValues(form),draft,error:null};
			if (!user) {
				const { name = "", identity = "", provider, organization = "", email = "", proof = "" } = typedValues(form);
				const token = await session.saveDraft({
					kind: "expert:" + build.id, version: config.version, responses: JSON.stringify(draft),
					name, identity, provider: provider ?? "", organization, email, proof,
				});
				if (!token) throw new DomainError("error.draft");
				return redirect(pagePath("signIn", { next: path + "?draft=" + token }), 303);
			}
			await checkRate(services, "edit");
			const entry = submission(form, content, draft);
			const file = form.get("photo");
			const photo = images && file instanceof File && file.size ? await resizePhoto(images, file) : undefined;
			entry.replies = await translateReplies(services.expertEngine,config.questions,draft,requestLang(args.request));
			const state = await repository.experts.submit(build.id, entry, photo);
			if (session.draft(new URL(args.request.url).searchParams.get("draft"))?.kind === "expert:" + build.id) session.clearDraft();
			session.setFlash(state === "published" ? "expert_published" : "expert_pending");
			return redirect(here + "#experts", 303);
		}
		if (!manage || !user) throw data(null, { status: 403 });
		await checkRate(services, "edit");
		if (view === "review") {
			const id = z.uuid().safeParse(form.get("entry")).data;
			if (!id || (command !== "published" && command !== "rejected")) throw new DomainError("error.choice");
			await repository.experts.review(build.id, id, command, form.has("affiliation"));
			session.setFlash(command === "published" ? "expert_published" : "expert_removed");
		} else {
			if (form.get("version") !== config.version) throw new DomainError("expert.changed");
			if (view === "questionnaire") {
				editor = parseSettings(form, true);
				const list = editor.questions;
				if (command !== "save") {
					const [change, position, detail] = command.split(":");
					const i = Number(position);
					const people = editor.targets.people ?? [];
					if (change === "defaults") editor.criteria = "";
					else if (change === "invite" && people.length < 50) people.push({ network:"site", identifier:"" });
					else if (change === "forget" && people[i]) people.splice(i,1);
					else if (change === "append" && list.length < 24) list.push({ ...initialQuestion, id: crypto.randomUUID(), card: false, stats: true });
					else if (change === "preview" && (position==="fr" || position==="en")) {
						const checked = parseSettings(form);
						const preview = await translateForm(services.expertEngine,checked,requestLang(args.request),config);
						return {editor,error:null,values:{},draft,preview,previewLang:position as "fr"|"en"};
					} else if (change === "duplicate" && list[i] && list.length<24) {
						list.splice(i+1,0,{...list[i],id:crypto.randomUUID()});
					} else if (change === "remove" && list[i] && list.length > 1) {
						if (list.some(q=>dependsOn(q,list[i]))) throw new DomainError("expert.rule_error");
						list.splice(i,1);
					} else if ((change === "up" || change === "down") && list[i]) {
						const first = change === "up" ? i-1 : i;
						if (!list[first] || !list[first+1] || dependsOn(list[first+1],list[first])) throw new DomainError("expert.rule_error");
						list.splice(first,2,list[first+1]!,list[first]!);
					} else if ((change === "rule" || change === "filter") && list[i] && list[i-1]) {
						const parent = list[i-1]!;
						const rules:Rule[] = list[i].rules ?? [];
						const choice = change==="filter" ? list[i].options.findLast(v=>!rules.some(r=>r.choice===v)) : undefined;
						if (change==="filter" && !choice || change==="rule" && rules.filter(r=>!r.choice).length>=6)
							throw new DomainError("expert.rule_error");
						const op = operators(parent)[0]!;
						rules.push({choice,source:parent.id,op,value:op==="is" ? choices(parent)[0] ?? "" : ""});
						list[i].rules=rules;
					} else if (change === "unrule" && list[i]?.rules) list[i]!.rules!.splice(Number(detail),1);
					else throw new DomainError("error.choice");
					return { editor, error: null, values: {}, draft };
				}
				const parsed = parseSettings(form);
				const people = parsed.targets.people ?? [];
				const handles = people.filter(p => p.network === "site").map(p => p.identifier);
				const profiles = handles.length ? await repository.mentionedPages(handles) : new Map();
				for (const person of people) if (person.network === "site") {
					const found = profiles.get(person.identifier);
					if (found?.type !== "person" || found.isMissing) throw new DomainError("error.team.unknown");
					person.identifier = found.id;
				}
				parsed.targets.people = [...new Map(people.map(p => [p.network + ":" + p.identifier,p])).values()];
				const title = itemRef(requestLang(args.request), build).title;
				const { language, message } = invitation(args.request, services.origin, title, here);
				const bilingual = await translateForm(services.expertEngine,parsed,language,config);
				await repository.experts.save(build.id, { ...bilingual, publish: config.publish }, { language, message });
			} else {
				await repository.experts.save(build.id, { ...config, publish: form.has("publish") });
			}
			session.setFlash("edited");
		}
		return redirect(path,303);
	} catch (error) {
		if (!(error instanceof DomainError)) throw error;
		return data({ error: { key: error.key, params: error.params }, editor, values: typedValues(form), draft }, { status: 400 });
	}
}

export default function Experts({ loaderData, actionData }: Route.ComponentProps) {
	const { t,lang } = useTexts();
	const shell = useShell();
	const { build, path, here, content, photos, opinion, view, manage, saved, responses } = loaderData;
	const base = here + "/experts/";
	const count = content.opinions.filter(o => o.state === "pending").length;
	const account = pagePath("signIn", { next: path });
	return <div className="expert-page">
		<nav className="path" aria-label={t("expert.path")}><ItemLink item={build} />
			{(opinion || view === "results") && <> / <a href={here + "#experts"}>{t("expert.title")}</a></>}
		</nav>
		{opinion ? <article>
			<h1 className="task-title"><Signature opinion={opinion} /></h1>
			<Responses opinion={opinion} />
		</article> : <>
			<h1 className="task-title">{manage ? t("tabs.manage") : loaderData.page.title}</h1>
			{manage && <nav className="tabs expert-tabs" aria-label={t("expert.title")}>
				<ul>
					<li><a href={here + "/manage"}>{t("team.manage")}</a></li>
					{tabs.map(tab => <li key={tab}>
						<a href={base + tab} aria-current={tab === view ? "page" : undefined}>{t(`expert.${tab}`)}{tab === "review" && count > 0 && " (" + count + ")"}</a>
					</li>)}
				</ul>
			</nav>}
			<ErrorText error={actionData?.error} />
			{actionData && 'preview' in actionData && actionData.preview && <section id="preview" className="expert-preview">
				<div className="section-head"><h2>{t("expert.preview")}</h2><a href="#form-editor">{t("expert.back")}</a></div>
				<div className="questionnaire" lang={actionData.previewLang}>
					<Criteria settings={actionData.preview} lang={actionData.previewLang} />
					<AnswerFields settings={actionData.preview} answers={{}} lang={actionData.previewLang} />
				</div>
			</section>}
			{view === "questionnaire" && <QuestionnaireEditor message={loaderData.invite} config={actionData?.editor ?? content.settings} />}
			{view === "review" && <ReviewQueue opinions={content.opinions} />}
			{(view === "stats" || view === "results") && <Statistics data={content} manage={manage} />}
			{view === "write" && <>
				<Criteria settings={content.settings} lang={lang} />
				{content.allowed ? <Questionnaire data={content} values={actionData?.values ?? saved ?? {}}
					answers={actionData?.draft ?? responses} photos={photos} here={account} />
					: <>
						<p>{t("expert.restricted")}</p>
						{shell?.user ? <form action="/actions/sign-out" method="post">
							<CsrfField /><input type="hidden" name="next" value={path} />
							<button name="intent" value="switch">{t("expert.switch")}</button>
						</form> : <a className="button primary" href={account}>{t("expert.login")}</a>}
					</>}
			</>}
		</>}
		{(view==="questionnaire" || view==="write") && <script src="/expert-form.js" integrity={EXPERT_INTEGRITY} defer />}
	</div>;
}
