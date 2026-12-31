import { RevisionList } from "~/components/revisions";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { bothLangs, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { pageInfo } from "~/lib/views/page";
import { revisionViews } from "~/lib/views/revisions";
import type { Route } from "./+types/changes";

const SHOWN = 50;

export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository } = getServices(context);
	return {
		page: pageInfo(lang, {
			title: t(lang, "nav.changes"), description: t(lang, "changes.intro"),
			alternates: bothLangs((other) => pagePath(other, "changes")), noindex: true,
		}),
		revisions: await revisionViews(repository, lang, await repository.recentChanges(SHOWN)),
	};
}

export default function Changes({ loaderData }: Route.ComponentProps) {
	return (
		<>
			<h1>{loaderData.page.title}</h1>
			<RevisionList revisions={loaderData.revisions} />
		</>
	);
}
