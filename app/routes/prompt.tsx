import { data, redirect } from "react-router";
import { ErrorText } from "~/components/forms";
import { OriginalSwitch, Translated } from "~/components/original";
import { ACCEPTED_FILES, FileScript, useFileRules } from "~/components/prompt-form";
import { BlockedRating, RatingForm, RatingList, RatingSummary, ReportLink } from "~/components/ratings";
import { Share } from "~/components/share";
import { CsrfField, TextToCopy, TopicLabels, useShell, useTexts } from "~/components/shell";
import { Verified } from "~/components/items";
import { extensionOf, IMAGE_TYPES } from "~/lib/domain/ratings";
import { tagRefs } from "~/lib/domain/tags";
import { attempt, checkRate, type FormError, type FormErrors, readForm, typedValues } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { changeRatings, isRatingIntent } from "~/lib/http/ratings.server";
import { isMessageKey, t } from "~/lib/i18n/messages";
import { inLang, pagePath, promptPath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { pageInfo } from "~/lib/views/page";
import { authorsOf, fileSize, promptTitle, ratingViews } from "~/lib/views/ratings";
import type { Route } from "./+types/prompt";

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, user, session, limits, protectConversation } = getServices(context);
	const prompt = await repository.ratings.prompt(params.prompt);
	if (!prompt) throw data(null, { status: 404 });
	const isPrivate = prompt.audience === "experts";
	if (isPrivate) protectConversation();
	const url = new URL(request.url);
	const [authorOf, ratings] = await Promise.all([
		authorsOf(repository, lang, [prompt.by]), ratingViews(repository, lang, prompt.ratings, !!user?.superadmin),
	]);
	const { title, titleLang, original, from } = promptTitle(lang, prompt);
	const refused = url.searchParams.get("refused") ?? "";
	return {
		page: pageInfo(lang, {
			title, titleLang, description: prompt.body, path: promptPath(prompt.id), noindex: isPrivate,
			crumbs: [{ label: t(lang, "rate.prompts.title"), href: pagePath("prompts") }, { label: title, lang: titleLang }],
		}),
		id: prompt.id, title: { text: title, lang: titleLang, original, from }, body: prompt.body, bodyLang: from === lang ? null : from,
		isPrivate, at: prompt.at, edited: prompt.edited, mine: prompt.mine, canDelete: prompt.mine || (!!user?.superadmin && !isPrivate),
		sharesFiles: prompt.sharesFiles, canSend: prompt.mine && !!repository.ratings.files,
		files: prompt.files.map(({ id, name, size }) => ({ id, name, bytes: size, size: fileSize(lang, size), isImage: extensionOf(name) in IMAGE_TYPES })),
		topics: tagRefs(lang, prompt.tags), author: authorOf(prompt.by), ratings,
		draft: session.contribution(prompt.id), limit: limits.message,
		/** Said by the address after a file was sent without the script. */
		refused: refused.startsWith("error.files.") && isMessageKey(refused) ? { key: refused } satisfies FormError : null,
	};
}

export async function action({ request, params, context }: Route.ActionArgs) {
	const services = getServices(context);
	const { repository: { ratings }, session, user } = services;
	const form = await readForm(request, services);
	const intent = String(form.get("intent"));
	const here = promptPath(params.prompt);
	const refuse = (errors: FormErrors) => data({ intent, errors, values: typedValues(form) }, { status: 400 });
	if (isRatingIntent(intent)) {
		const result = await changeRatings(services, form, requestLang(request), { prompt: params.prompt }, here);
		return result.response ?? refuse(result.errors);
	}
	if (intent !== "remove_file" || !ratings.files) throw data(null, { status: 400 });
	if (!user) throw redirect(pagePath("signIn", { next: here }), 303);
	const { error } = await attempt(async () => {
		await checkRate(services, "edit");
		await ratings.files?.remove(params.prompt, String(form.get("file")));
	});
	if (error) return refuse({ files: error });
	session.setFlash("edited");
	return redirect(`${here}#files`, 303);
}

export default function PromptPage({ loaderData, actionData }: Route.ComponentProps) {
	const { lang, t, date } = useTexts();
	const shell = useShell();
	const { id, title, body, author, files, ratings, mine, isPrivate } = loaderData;
	const here = promptPath(id);
	const failed = actionData?.intent === "rate" ? actionData : loaderData.draft ? { intent: "rate", values: loaderData.draft, errors: {} } : undefined;
	const own = ratings.find((one) => one.mine);
	const rules = useFileRules({ files: files.length, bytes: files.reduce((sum, { bytes }) => sum + bytes, 0) });
	return (
		<>
			<p className="eyebrow"><a href={pagePath("prompts")}>{t("prompt.kind")}</a></p>
			<h1 className="prompt-title"><Translated ofPage inline from={title.from} original={title.original}><span lang={title.lang ?? undefined}>{title.text}</span></Translated></h1>
			{title.original && <div className="page-tools"><OriginalSwitch from={title.from} provenance="automatic" /></div>}
			<div className="row prompt-facts">
				{author.picture && <img src={author.picture} alt="" width="28" height="28" />}
				<span>{author.href ? <a href={author.href}>{author.name}</a> : author.name}{author.verified && <Verified expert={author.expert} />}</span>
				<time className="meta" dateTime={loaderData.at}>{date(loaderData.at)}{loaderData.edited && ` · ${t("discussion.edited")}`}</time>
				{!isPrivate && <Share path={inLang(lang, here)} text={t("share.text.item", { title: title.text })} open={shell?.flash === "prompt_published"} />}
				{mine && <a href={promptPath(id, "edit")}>{t("prompt.edit")}</a>}
				{!mine && loaderData.canDelete && <a href={`${promptPath(id, "edit")}#delete`}>{t("prompt.delete")}</a>}
				{!mine && <span className="meta"><ReportLink path={here} /></span>}
			</div>
			{loaderData.topics.length > 0 && <TopicLabels topics={loaderData.topics} />}
			{isPrivate && mine && <p className="notice"><strong>{t("prompt.private")}</strong> {t("pro.notice")}</p>}
			<div className="prompt-text" lang={loaderData.bodyLang ?? undefined}><TextToCopy label={t("prompt.kind")}>{body}</TextToCopy></div>
			{(files.length > 0 || loaderData.canSend) && (
				<section>
					<h2 id="files">{t("prompt.files_list")}</h2>
					{loaderData.canSend && <p className="hint">{t(loaderData.sharesFiles ? "prompt.files_shared" : `prompt.files_${isPrivate ? "experts" : "everyone"}`)}</p>}
					{files.length > 0 && <ul className="file-list">
						{files.map((file) => (
							<li key={file.id}>
								<a href={`${promptPath(id, "files")}/${file.id}`}>
									{file.isImage && <img src={`${promptPath(id, "files")}/${file.id}`} alt="" loading="lazy" />}{file.name}
								</a>{" "}
								<span className="meta">{file.size}</span>
								{mine && <form method="post" action={`${here}#files`}>
									<CsrfField />
									<input type="hidden" name="file" value={file.id} />
									<button className="as-link" name="intent" value="remove_file" aria-label={t("prompt.files_remove", { name: file.name })}>×</button>
								</form>}
							</li>
						))}
					</ul>}
					<ErrorText error={actionData?.errors.files ?? loaderData.refused} />
					{loaderData.refused && !isPrivate && <p><a href={`${promptPath(id, "edit")}?audience=experts`}>{t("prompt.to_pro")}</a></p>}
					{loaderData.canSend && (
						<form method="post" encType="multipart/form-data" action={promptPath(id, "files")} className="prompt-files" data-files={rules}
							data-audience={isPrivate ? "experts" : "everyone"} data-to-pro={isPrivate ? undefined : `${promptPath(id, "edit")}?audience=experts`}>
							<CsrfField />
							<ul className="file-list" />
							<div className="file-status" role="status" />
							<label className="button">{t("prompt.files_add")}<input type="file" name="file" multiple accept={ACCEPTED_FILES} className="visually-hidden" /></label>
							<noscript><button>{t("prompt.files_send")}</button></noscript>
							<FileScript />
						</form>
					)}
				</section>
			)}
			<section className="reviews" data-item={id}>
				<h2 id="reviews">{t("review.title")}</h2>
				<ErrorText error={actionData?.errors.rating} />
				<RatingSummary ratings={ratings} />
				{!ratings.length && <p className="empty">{t("rate.none")}</p>}
				<RatingList ratings={ratings} here={here} owner={mine} ofPrompt />
				{mine && loaderData.draft?.intent === "rate" && <BlockedRating here={here} draft={loaderData.draft} reason="error.rating.own" />}
				{!mine && <RatingForm here={here} limit={loaderData.limit} failed={failed} mine={own} expert={isPrivate ? t("rate.expert.prompt") : null} />}
			</section>
		</>
	);
}
