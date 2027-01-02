import {data} from "react-router";
import {csv} from "~/lib/domain/surveys";
import {requestLang} from "~/lib/http/lang";
import {getServices} from "~/lib/services.server";
import {requireItem} from "~/lib/views/item-page";
import {readSurvey,surveyTable} from "~/lib/views/survey";
import type {Route} from "./+types/survey-export";

export async function loader({context,request,params}:Route.LoaderArgs) {
	const services=getServices(context);
	services.protectConversation();
	const view=params.view;
	if (view!=="public" && view!=="full") throw data(null,{status:404});
	if (view==="full" && !services.user) throw data(null,{status:403});
	const item=await requireItem(services.repository,request,params.slug);
	if (!item.isMissing || item.type==="build") throw data(null,{status:404});
	const page=await readSurvey(services.repository,item.id,view);
	const {head,body}=surveyTable(page.rows ?? [],requestLang(request));
	return new Response(csv([head,...body]),{headers:{
		"Content-Type":"text/csv; charset=utf-8",
		"Content-Disposition":'attachment; filename="survey-'+view+'.csv"',
		"Cache-Control":"private, no-store",
		"X-Content-Type-Options":"nosniff",
	}});
}
