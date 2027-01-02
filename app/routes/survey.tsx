import {data,redirect} from "react-router";
import {AnswerFields} from "~/components/expert-fields";
import {ErrorText} from "~/components/forms";
import {ItemLink} from "~/components/items";
import {QuestionnaireEditor} from "~/components/questionnaire";
import {CsrfField,useShell,useTexts} from "~/components/shell";
import {editQuestionnaire} from "~/lib/domain/edit-questionnaire";
import {DomainError} from "~/lib/domain/errors";
import {parseSettings,readAnswers,validateAnswers,type Settings} from "~/lib/domain/experts";
import {initialSurvey} from "~/lib/domain/surveys";
import {checkRate,readForm} from "~/lib/http/forms";
import {requestLang} from "~/lib/http/lang";
import {EXPERT_INTEGRITY} from "~/lib/http/security";
import {t} from "~/lib/i18n/messages";
import {itemPath,pagePath} from "~/lib/i18n/paths";
import {getServices} from "~/lib/services.server";
import {translateForm} from "~/lib/translator/experts";
import {requireItem} from "~/lib/views/item-page";
import {pageInfo} from "~/lib/views/page";
import {itemRef} from "~/lib/views/present";
import {readSurvey,surveyTable} from "~/lib/views/survey";
import type {Route} from "./+types/survey";

async function access({request,context,params}:Route.LoaderArgs|Route.ActionArgs) {
	const services=getServices(context);
	services.protectConversation();
	const item=await requireItem(services.repository,request,params.slug);
	const view=params.view ?? "answer";
	if (!item.isMissing || item.type==="build" || view!=="answer" && view!=="edit" && view!=="public" && view!=="full")
		throw data(null,{status:404});
	const here=itemPath(item.slugs.en);
	const base=here+"/survey";
	const path=view==="answer" ? base : base+"/"+view;
	if ((view==="edit" || view==="full") && !services.user) throw redirect(pagePath("signIn",{next:path}));
	if (view==="edit" && item.outcome) throw data(null,{status:403});
	const content=await readSurvey(services.repository,item.id,view);
	return {view,services,here,path,base,item,content,lang:requestLang(request)};
}

export async function loader(args:Route.LoaderArgs) {
	const {view,here,path,base,item,content,lang,services}=await access(args);
	const title=t(lang,view==="public" ? "expert.survey_public" : view==="full" ? "expert.survey_full" : "expert.survey");
	const config=view==="answer" && content.config ?
		await translateForm(services.expertEngine,content.config,lang,undefined,lang) : content.config ?? initialSurvey;
	return {page:pageInfo(lang,{title,path,description:title,noindex:true}),view,path,here,base,item:itemRef(lang,item),config,
		answered:content.answered,manager:content.manager,publish:content.publish,exists:content.exists,open:content.open,
		table:content.rows ? surveyTable(content.rows,lang) : null};
}

export async function action(args:Route.ActionArgs) {
	const {view,services,item,content,lang,path}=await access(args);
	if (!services.user || view!=="edit" && view!=="answer") throw data(null,{status:403});
	const form=await readForm(args.request,services,512*1024);
	await checkRate(services,"edit");
	const config=content.config ?? initialSurvey;
	const command=String(form.get("action"));
	const answers=view==="answer" ? readAnswers(form,config.questions) : {};
	let editor:Settings|undefined;
	try {
		if (form.get("version")!==config.version) throw new DomainError("expert.changed");
		if (view==="answer") {
			if (command==="refresh") return {error:null,editor,answers};
			validateAnswers(config.questions,answers);
			await services.repository.surveys.answer(item.id,config.version,answers);
		} else {
			editor=parseSettings(form,true,true);
			if (command==="preview:fr" || command==="preview:en") {
				const preview=await translateForm(services.expertEngine,parseSettings(form,false,true),lang,config);
				return {editor,answers,error:null,preview,previewLang:command==="preview:fr" ? "fr" as const : "en" as const};
			}
			if (command!=="save") {
				editQuestionnaire(editor,command,true);
				return {editor,answers,error:null};
			}
			const parsed=parseSettings(form,false,true);
			await services.repository.surveys.save(item.id,await translateForm(services.expertEngine,parsed,lang,config));
			services.session.setFlash("edited");
		}
		return redirect(path,303);
	} catch(error) {
		if (!(error instanceof DomainError)) throw error;
		return data({editor,answers,error:{key:error.key,params:error.params}},{status:400});
	}
}

export default function Survey({loaderData,actionData}:Route.ComponentProps) {
	const {lang,t}=useTexts();
	const user=useShell()?.user;
	const {item,view,base,path,config,answered,table,open,manager,publish,exists}=loaderData;
	return <div className="expert-page">
		<nav className="path" aria-label={t("expert.path")}><ItemLink item={item}/></nav>
		<div className="section-head">
			<h1 className="task-title">{loaderData.page.title}</h1>
			{table && <a href={path+"/download.csv"} download>{t("expert.download")}</a>}
		</div>
		{(manager || publish) && <nav className="row survey-links">
			{open && view!=="answer" && !answered && <a href={base}>{t("expert.respond")}</a>}
			{publish && view!=="public" && <a href={base+"/public"}>{t("expert.survey_public")}</a>}
			{manager && exists && view!=="full" && <a href={base+"/full"}>{t("expert.survey_full")}</a>}
			{manager && view!=="edit" && item.stage!=="closed" && <a href={base+"/edit"}>{t("expert.edit_survey")}</a>}
		</nav>}
		<ErrorText error={actionData?.error}/>
		{view==="edit" && <>
			{actionData && "preview" in actionData && actionData.preview && <section id="preview" className="expert-preview">
				<div className="section-head"><h2>{t("expert.preview")}</h2><a href="#form-editor">{t("expert.back")}</a></div>
				<div className="questionnaire" lang={actionData.previewLang}>
					<AnswerFields settings={actionData.preview} answers={{}} lang={actionData.previewLang}/>
				</div>
			</section>}
			<QuestionnaireEditor survey config={actionData?.editor ?? config}/>
		</>}
		{view==="answer" && (answered ? <p role="status">{t("expert.answered")}</p> : <>
			<p className="meta">{t("expert.survey_notice")}</p>
			{user ? <form className="questionnaire" method="post">
				<CsrfField/><input type="hidden" name="version" value={config.version}/>
				<AnswerFields settings={config} answers={actionData?.answers ?? {}} lang={lang}/>
				{config.questions.some(q=>q.rules?.length) && <noscript>
					<button name="action" value="refresh" formNoValidate>{t("expert.update")}</button>
				</noscript>}
				<button className="primary" name="action" value="answer">{t("expert.submit_response")}</button>
			</form> : <a className="button primary" href={pagePath("signIn",{next:path})}>{t("expert.survey_login")}</a>}
		</>)}
		{table && (table.body.length ? <div className="survey-table" role="region" aria-label={loaderData.page.title}>
			<table><thead><tr>{table.head.map((v,i)=><th scope="col" key={i}>{v}</th>)}</tr></thead>
				<tbody>{table.body.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody>
			</table></div> : <p className="meta">{t("expert.no_answers")}</p>)}
		{!table && <script src="/expert-form.js" integrity={EXPERT_INTEGRITY} defer/>}
	</div>;
}
