import { translateExpertPage } from "~/lib/translator/experts";
import { LIMITS, translationLimits } from "~/lib/domain/limits";
import { isbot } from "isbot";
import { MentionList } from "~/components/mention-list";
import { MemberName } from "~/components/team";
import { ROLES } from "~/lib/domain/team";
import { Feedback } from "~/components/feedback";
import { data, redirect } from "react-router";
import { z } from "zod";
import { ExpertSection } from "~/components/experts";
import { BuildSections } from "~/components/build-sections";
import { BuildTeam } from "~/components/build-team";
import { ConfirmUse, RequestActions, SolutionList } from "~/components/item-actions";
import { Tasks } from "~/components/tasks";
import { DiscardDraft, ErrorText } from "~/components/forms";
import { Discussion } from "~/components/discussion";
import { ItemImage } from "~/components/item-image";
import { ItemHeading, ItemTabs } from "~/components/item-tabs";
import { ExternalLink, ItemLink, ItemList, ItemSeries, NetworkIcon } from "~/components/items";
import { Markdown, PageDescription } from "~/components/markdown";
import { BlockedRating, RatingForm, RatingList, RatingSummary } from "~/components/ratings";
import { ReviewForm, Reviews } from "~/components/reviews";
import { LinkForm } from "~/components/link-form";
import { OriginalSwitch, Translated } from "~/components/original";
import { StageIcon } from "~/components/stage-icon";
import { CsrfField, TextToCopy, TopicLabels, useShell, useTexts, WebLink } from "~/components/shell";
import { picturePath } from "~/lib/domain/drawings";
import { openIssues, repositoryPath } from "~/lib/domain/mentions";
import { cleanBackdrop } from "~/lib/domain/backdrop";
import { allFields, byVisits } from "~/lib/domain/search";
import { DomainError } from "~/lib/domain/errors";
import { mark, withCurrent } from "~/lib/domain/edits";
import { stageOf } from "~/lib/domain/stages";
import { acceptsImage, isPeople, isLang, isResource, isUsable, reusable, type ItemFields } from "~/lib/domain/types";
import {
	attempt, checkRate, type FormErrors, line, paragraphs, parseForm, readIllustratedForm,
	typedValues, languageChoice, textLanguage,
} from "~/lib/http/forms";
import { tagRefs } from "~/lib/domain/tags";
import { requestLang } from "~/lib/http/lang";
import { languageName, licenseText, t, verbBefore } from "~/lib/i18n/messages";
import { itemPath, itemTextPath, messagesPath, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import type { Flash } from "~/lib/session/session";
import {
	isBareProfile, itemCrumbs, itemJsonLd, itemTabs, lookupNames, requireItem,
} from "~/lib/views/item-page";
import { changeRatings, isRatingIntent } from "~/lib/http/ratings.server";
import { ratingViews } from "~/lib/views/ratings";
import { changeRelation } from "~/lib/http/relations.server";
import { linkProposals, removableLinks } from "~/lib/views/links-view";
import { pageInfo } from "~/lib/views/page";
import { buildSections, editedLang, requestsToGather, solutionsOf } from "~/lib/views/build";
import { type Offering, offering } from "~/lib/views/solutions";
import { assistantMessage, linkedItems, surroundings } from "~/lib/views/plain-text";
import { firstWritten, itemRef, listEntry, localize, proofText, stageText, toneOf } from "~/lib/views/present";
import { messageAnchor } from "~/lib/views/revisions";
import { tasksOf } from "~/lib/domain/tasks";
import { markdownText } from "~/lib/views/markdown";
import { namesIn, resolve } from "~/lib/views/rich-text";
import type { Route } from "./+types/item";

/** Their items get a list of their own. */
const LISTED_VERBS: ReadonlySet<string> = new Set(["verb.needs.out", "verb.maintained_by.in"]);

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, user, origin, limits, session, expertEngine } = getServices(context);
	const item = await requireItem(repository, request, params.slug);
	if (new URL(request.url).searchParams.has("team")) throw redirect(itemPath(item.slugs.en, "manage") + "#team");
	const taskId = new URL(request.url).searchParams.get("task") || undefined;
	const taskIds = item.isMissing
		? (await repository.taskIds([item.id]))[item.id] ?? [] : [];
	const task = taskId ? tasksOf(firstWritten(lang, item.text, "todo").text)?.[taskIds.indexOf(taskId)] : null;
	if (taskId && !task) throw data(null, { status: 404 });
	// Count browser navigations, never social previews, Markdown, prefetch or form submissions.
	const headers = request.headers;
	const visit = !isPeople(item.type) && request.method === "GET" && headers.get("Sec-Fetch-Dest") === "document"
		&& !/prefetch|prerender/i.test([headers.get("Sec-Purpose"), headers.get("Purpose")].join(" "))
		&& !isbot(headers.get("User-Agent") ?? "");
	const [links, messages, maintained, reported, imageVersion, team, visits, uses, myDomain, mentions, votes, backdrop, rated] = await Promise.all([
		repository.linksOf([item.id]),
		repository.messagesOf(item.id, taskId),

		user ? repository.maintainedItems() : [],
		user ? repository.reportedMessages() : new Set<string>(),
		acceptsImage(item) ? repository.images?.version(item.id) : null,
		item.managed ? repository.team(item.id) : [],
		visit ? repository.visit(item.id).catch(() => null) : null,

		isUsable(item) ? repository.usesOf(item.id).catch(() => []) : [],
		user && isUsable(item) ? repository.myDomain().catch(() => null) : null,
		repository.mentionsOf(item.id),
		isPeople(item.type) ? null : repository.messageVotes(item.id).catch(() => null),
		item.type === "build" ? repository.backdrops.version(item.id).catch(() => null) : null,
		item.type === "project" && !item.isMissing ? repository.ratings.of(item.id) : null,
	]);
	if (item.stats && visits != null) item.stats.visits = visits;
	const mentionTasks = await repository.messageTasks(mentions.flatMap(m => m.messageId ?? []));
	const items = await repository.getItems([...(item.solutions ?? []), ...mentions.map(m => m.itemId), ...links.flatMap((link) => [link.from, link.to]), ...team.flatMap(m => m.profile ?? [])]);
	const profiles = await repository.profiles([...[...messages, ...uses].map((one) => one.by), ...(isPeople(item.type) || item.isMissing ? [item.createdBy] : [])]);
	const authors = await repository.getItems([...profiles.values()].flatMap((one) => one.itemId ?? []));

	const creator = isPeople(item.type) ? profiles.get(item.createdBy) : undefined;
	const owner = creator?.itemId === item.id ? creator : undefined;
	const passage = localize(lang, item.text);
	const conversation = messages.map((message) => ({ message, passage: localize(lang, message.text) }));
	const written = allFields(item).flatMap((f) => [f.title, f.summary, f.body, f.already, f.todo, f.goal ?? ""]);
	const lookup = await lookupNames(repository, lang, [
		...written,
		...conversation.flatMap((one) => [one.passage.fields.text, one.passage.original?.text ?? ""]),
	]);

	const around = surroundings(lang, item, links, items, team);
	const { neededBy, usedBy } = around;
	const linked = linkedItems(item, links, items);
	const isMine = maintained.some((one) => one.id === item.id);
	const myProjects = maintained.filter((one) => one.type === "project" && !one.isMissing);
	const isMyProject = (one: { id: string }) => myProjects.some((mine) => mine.id === one.id);

	const myUse = uses.find((use) => use.by === user?.id);
	const isOnTeam = isMine || (!!user?.itemId && team.some((member) => member.profile === user.itemId));
	const authorOf = (by: string) => {
		const profile = profiles.get(by);
		const author = profile?.itemId ? authors.get(profile.itemId) : undefined;
		return {
			name: profile?.name ?? t(lang, "author.gone"), picture: profile ? picturePath(profile) : null,
			verified: !!author?.verified, expert:!!author?.expertise, href: author ? itemPath(author.slugs.en) : null,
		};
	};
	const references = (texts: string[]) => namesIn(texts).flatMap((name) => {
		const ref = lookup(name);
		return ref ? [[name, ref] as const] : [];
	});
	const views = conversation.map(({ message, passage: shown }) => {
		const author = authorOf(message.by);
		return {
			id: message.id, parentId: message.parentId, at: message.at, edited: message.edited, author: author.name, picture: author.picture,
			verified: author.verified, expert:author.expert, authorHref: author.href, domain: uses.find((use) => use.messageId === message.id)?.domain ?? null,
			lang: shown.lang, state: shown.state, from: shown.from, provenance: shown.provenance,
			text: shown.fields.text, original: shown.original?.text ?? null,
			names: references([shown.fields.text, shown.original?.text ?? ""]),
			votes: votes?.get(message.id),
			reported: reported.has(message.id), isMine: message.by === user?.id, canDelete: message.by === user?.id || !!user?.superadmin,
			editableText: message.by === user?.id ? message.text.original.text : null,
		};
	});
	const reviewed = new Set(uses.flatMap((use) => use.messageId ?? []));
	const said = (isReview: boolean) => conversation.filter(({ message }) => reviewed.has(message.id) === isReview)
		.map(({ message, passage: shown }) => ({
			...authorOf(message.by), at: message.at, text: shown.fields.text,
			domain: uses.find((use) => use.messageId === message.id)?.domain ?? null,
		}));
	const reviews = views.filter((one) => reviewed.has(one.id));
	const discussion = views.filter((one) => !reviewed.has(one.id));

	const linkQuery = (new URL(request.url).searchParams.get("link") ?? "").trim().slice(0, 200);
	const { title, summary, body } = passage.fields;
	const listOf = (name: "already" | "todo") => {
		const found = firstWritten(lang, item.text, name);
		return { lines: found.text, lang: found.lang };
	};
	const stage = stageOf(item);
	const description = markdownText(summary || body);
	// Give social networks a fresh address after an edit, without putting the text into the URL.
	const content = JSON.stringify(["v8", item.type, stage, title, summary || body, owner && picturePath(owner)]);
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
	const version = [...new Uint8Array(digest, 0, 8)].map(byte => byte.toString(16).padStart(2, "0")).join("");
	const preview = owner
		? `/photos/${owner.id}?share=${lang}&v=${version}`
		: `/images/share/${lang}/${item.id}?v=${version}${imageVersion ? `&image=${imageVersion}` : ""}`;
	const needs = item.type === "project" ? linked("needs", "to").filter((one) => one.isMissing && !one.outcome) : [];
	const works = isPeople(item.type) ? byVisits(linked("maintained_by", "from")) : [];
	const draft = session.contribution(taskId ?? item.id);
	// Whoever the team keeps hidden stays out of what search engines read.
	const maintainers = (item.managed
		? team.flatMap((member) => (member.visible && member.role !== "contributor" && member.profile ? items.get(member.profile) ?? [] : []))
		: around.maintainers).map((one) => ({ name: itemRef(lang, one).title, href: itemPath(one.slugs.en), organization: one.type === "organization" }));
	const paramsForReply = new URL(request.url).searchParams;
	const replyTo = paramsForReply.get("replyTo");
	const isBuild = item.type === "build";
	const isOpenRequest = stage === "request";
	const tabs = itemTabs(item, discussion.length, links, user);
	const arranges = isBuild && stage !== "closed" && !!user && !!item.canArrange;
	const leads = !!user && (!!item.canManage || (!item.managed && item.createdBy === user.id));
	// The group build of a request, and the ones it could join.
	const partOf = item.buildId ? (await repository.getItems([item.buildId])).get(item.buildId) : undefined;
	const canMove = isOpenRequest && !partOf && !!tabs.edit;
	const [offers, parts, toGather, openBuilds, helped, experts, held,survey] = await Promise.all([
		isOpenRequest || (isBuild && stage !== "closed") ? offering(repository, lang, paramsForReply, { already: item.solutions ?? [], maintained, max: limits.query })
			: ({ query: "", matches: [], chosen: null, own: [] } satisfies Offering),
		isBuild ? buildSections(repository, lang, item, links, user) : null,
		arranges ? requestsToGather(repository, user, []) : [],
		canMove && user ? repository.listItems({ stage: "build" }) : [],
		repository.getItems([...new Set([...needs, ...linked("solves", "to")].flatMap((one) => one.buildId ?? []))]),
		isBuild ? repository.experts.read(item.id, "public").then(page=>
			translateExpertPage(expertEngine,page,lang,item.text.lang==="fr" ? "fr" : "en","cards")) : null,
		isOpenRequest ? repository.heldProjects(item.id) : [],
		item.isMissing && !isBuild ? repository.surveys.read(item.id,"status") : null,
	]);
	const solutions = parts ? [] : solutionsOf(lang, item, links, items, (link) => leads || !!item.canArrange || link.by === user?.id);
	const partLink = links.find((link) => link.verb === "part_of" && link.from === item.id && link.to === partOf?.id);

	return {
		page: pageInfo(lang, {
			title: task ? markdownText(task.label) : title, titleLang: passage.lang === lang ? null : passage.lang,
			headTitle: !task && summary && !isPeople(item.type) ? t(lang, "plain.fact", { name: title, value: description }) : undefined,
			description: description || works.map((one) => itemRef(lang, one).title).join(", ") || title,
			noindex: !!task || isBareProfile(item, works.length),
			shareImage: { path: preview, alt: title },
			path: itemPath(item.slugs.en) + (taskId ? "?task=" + taskId : ""), crumbs: itemCrumbs(lang, item),
			jsonLd: itemJsonLd(lang, item, {
				origin, image: imageVersion ? `/images/${item.id}/${imageVersion}` : owner ? picturePath(owner) : undefined,
				author: maintainers.find(({ href }) => href === authorOf(item.createdBy).href), maintainers,
				reviews: said(true), messages: said(false),
			}),
			text: itemTextPath(lang, item.slugs.en),

		}),
		tabs,
		heading: title.includes("@") ? resolve(title, lookup) : null,
		mentions: mentions.flatMap(({ itemId, messageId }) => {
			const source = items.get(itemId);
			if (!source) return [];
			const ref = itemRef(lang, source);
			if (messageId) ref.href += messageAnchor(mentionTasks, messageId);
			return [{ ref, discussion: !!messageId }];
		}),
		item: itemRef(lang, item),
		offering: offers, currentSection: paramsForReply.get("section"),
		solutions, held: held.map(one => ({id:one.id,title:one.title})),
		/** The group build of a request. The link is there for the people who can take the request out. */
		partOf: partOf ? { ref: itemRef(lang, partOf), link: !partOf.outcome && partLink && (leads || item.canArrange) ? partLink.id : null } : null,
		experts,survey, sections: parts?.sections ?? null, canArrange: arranges,
		toGather: toGather.map((one) => itemRef(lang, one)),
		canTick: isOpenRequest && !!user && !!tabs.edit,
		imageVersion,
		backdrop: backdrop && `/images/builds/${item.id}/${backdrop}`,
		buildTeam: arranges ? { manage: item.canManage ? tabs.manage : null, drawing: repository.backdrops.save ? { version: backdrop } : null } : null,
		picture: owner ? picturePath(owner) : null,
		contact: item.verified && owner && owner.id !== user?.id ? messagesPath(owner.id) : null,
		// Someone who just arrived is shown where to say who they are.
		completeProfile: item.id === user?.itemId && !summary && !body ? itemPath(item.slugs.en, "edit") : null,
		text: {
			lang: passage.lang, state: passage.state, from: passage.from, provenance: passage.provenance,
			names: references(written),
			summary, body, already: listOf("already"), todo: listOf("todo"), goal: firstWritten(lang, item.text, "goal"),
			original: passage.original && {
				title: passage.original.title,
				summary: passage.original.summary,
				body: passage.original.body,
				goal: passage.original.goal ?? "",
				already: passage.original.already,
				todo: passage.original.todo,
			},
		},
		facts: {
			experts: experts?.opinions.length ?? 0,
			stage: stage && { name: stage, text: stageText(lang, item) ?? "", href: itemPath(item.slugs.en, "history") },
			movedUrl: item.movedUrl,
			url: item.url, repository: repositoryPath(item.url ?? ""), github: item.github, license: item.license ?? item.github?.license,
			githubOwner: item.github?.owner ?? (item.url && openIssues(item.url) ? repositoryPath(item.url)?.split("/")[1] : null),
			offers: reusable(item),
			builds: [...helped.values()].filter((one) => !one.outcome).map((one) => itemRef(lang, one)),
			neededBy: parts?.neededBy ?? neededBy.map((one) => itemRef(lang, one)),
			usedBy: usedBy.map((one) => itemRef(lang, one)),
			neededCount: item.neededBy, solutionCount: solutions.length,
			proof: proofText(lang, item.isMissing ? 0 : item.usedBy, uses),
			managed: !!item.managed,
			members: team.map(m => {
				const person = m.profile && items.get(m.profile);
				return { ...m, ref: person ? itemRef(lang, person) : null };
			}),

			topics: tagRefs(lang, item.tags),
		},

		issues: item.url && !item.isMissing ? openIssues(item.url) : null,
		needs: needs.map((one) => listEntry(lang, one)),
		works: works.map((one) => listEntry(lang, one)),
		// What a list of the page already says is not repeated as a sentence.
		sentences: around.sentences
			.map(({ verb, others }) => ({
				verb, others: others.filter(({ id }) => ![...needs, ...works].some((one) => one.id === id && LISTED_VERBS.has(verb))),
			}))
			.filter(({ others }) => others.length > 0),
		assistant: item.isMissing && stage !== "closed"
			? {
					message: assistantMessage(lang, item, around, origin),
					text: itemTextPath(lang, item.slugs.en),
				}
			: null,
		viewer: user && {
			manage: isMine || (!!item.canManage && !isPeople(item.type)),
			builds: canMove ? openBuilds.filter((one) => one.canArrange).map((one) => itemRef(lang, one)) : null,
			openNeed: paramsForReply.has("need"),
			canNeed: item.isMissing && stage !== "closed"
				? myProjects.filter((one) => !neededBy.some((other) => other.id === one.id)).map((one) => itemRef(lang, one))
				: [],
			alreadyNeeds: item.isMissing
				? neededBy.filter(isMyProject).map((one) => ({
						ref: itemRef(lang, one), link: links.find((link) => link.verb === "needs" && link.from === one.id)?.id ?? "",
					}))
				: [],
			toConfirm: item.isMissing ? [] : neededBy.filter(isMyProject).map((one) => itemRef(lang, one)),
			// What this project needs is asked from its own page.
			askFor: (isMine || item.canManage) && item.type === "project" ? pagePath("add", { kind: "missing", project: item.id }) : null,
			canClaim: !!user.superadmin && !item.managed && !isPeople(item.type) && item.type !== "standard",
		},
		linking: user && !item.isMissing && !isBuild
			? {
					query: linkQuery,
					mine: removableLinks(lang, item, links, items, user, maintained),
					proposals: linkQuery
						? await linkProposals(repository, {
								lang, here: item, text: linkQuery, origin, links, user,
								maintained: new Set(maintained.map((one) => one.id)),
							})
						: [],
				}
			: null,
		expanded: new URL(request.url).searchParams.get("expand"),
		taskIds, task: task && taskId ? { id: taskId, title: markdownText(task.label) || task.label } : null,
		messages: discussion,
		replyTo: replyTo && discussion.some(message => message.id === replyTo && !message.parentId) ? replyTo : null,
		draft,
		blockedReview: draft?.intent === "use" && (isOnTeam || myUse?.messageId)
			? t(lang, isOnTeam ? "error.use.own" : "error.use.reviewed") : null,
		// The people who look after a page only see this once someone wrote something.
		reviews: isUsable(item) && (uses.length > 0 || !isOnTeam) ? {
			reviews,
			users: uses.filter((use) => !use.messageId).map((use) => {
				const { name, href, verified, expert } = authorOf(use.by);
				return { id: use.by, name, href, verified, expert, domain: use.domain };
			}),
			mine: !isOnTeam
				? { declared: !!myUse, reviewed: !!myUse?.messageId, domain: myDomain, isShown: !!myUse?.domain }
				: null,
		} : null,
		rated: rated && {
			open: rated.open, asksExpert: rated.asksExpert, ratings: await ratingViews(repository, lang, rated.ratings, !!user?.superadmin),
			/** The people who look after the project ask for reviews, and never write one. */
			isOnTeam, owns: isMine, manages: isMine || !!item.canManage, canRate: rated.open && !isOnTeam,
		},
		limits,
	};
}

export interface ItemActionResult {
	intent: string;
	errors: FormErrors;
	values: Record<string, string>;
}

export async function action({ request, params, context }: Route.ActionArgs) {
	const lang = requestLang(request);
	const services = getServices(context);
	const { repository, limits, session, user } = services;
	const form = await readIllustratedForm(request, services);
	const item = await requireItem(repository, request, params.slug, undefined, 307);
	const taskId = new URL(request.url).searchParams.get("task") || undefined;
	if (taskId && (!item.isMissing || !(await repository.taskIds([item.id]))[item.id]?.includes(taskId))) throw data(null, { status: 404 });
	const here = itemPath(item.slugs.en) + (taskId ? "?task=" + taskId : "");
	const intent = String(form.get("intent"));
	const refuse = (errors: FormErrors) =>
		data<ItemActionResult>({ intent, errors, values: typedValues(form) }, { status: 400 });
	const done = (flash: Flash, hash = "") => {
		session.setFlash(flash);
		return redirect(here + hash, 303);
	};
	const text = (name: string) => {
		const value = form.get(name);
		return typeof value === "string" ? value : "";
	};

	// No guest action writes to the register. Return to the same page and form for confirmation.
	const contribution = session.contribution(taskId ?? item.id);
	const draftId = text("draft");
	const parent = intent === "reply" ? text("parent") : "";
	if (parent && !/^[a-zA-Z0-9-]{1,64}$/.test(parent)) throw data(null, { status: 400 });
	// On a group build, most gestures are about one of its sections.
	const target = text("target") || item.id;
	if (!/^[\w-]{1,100}$/.test(target)) throw data(null, { status: 400 });
	const place = target === item.id ? "" : `#section-${target}`;
	const writing = (parent ? "reply-" + parent : intent) + ":" + (taskId ?? item.id);
	if (intent === "reply" || intent === "use") {
		const reply = intent === "reply";
		if (reply ? isPeople(item.type) : !isUsable(item)) throw data(null, { status: 403 });
		const anchor = parent ? "#reply-" + parent : reply ? "#reply" : "#use";
		if (draftId && (contribution?.draft !== draftId || contribution.intent !== intent || (contribution.parent ?? "") !== parent)) {
			form.delete("draft");
			return refuse({ form: { key: "add.expired" } });
		}
		if ((draftId || parent) && form.has("discard")) {
			if (draftId) session.clearContribution();
			session.finishWriting(writing);
			return redirect(here + (parent ? "#message-" + parent : anchor), 303);
		}
		if (!user) {
			const parsed = parseForm(z.object({
				lang: languageChoice, text: paragraphs(limits.message, reply ? "error.message.empty" : undefined),
			}), form);
			if (parsed.errors) return refuse(parsed.errors);
			const id = await session.saveDraft({ item: taskId ?? item.id, intent, ...(parent && { parent }), ...parsed.value });
			if (!id) return refuse({ form: { key: "error.draft" } });
			const next = here + (taskId ? "&draft=" : "?draft=") + id + anchor;
			return redirect(pagePath("signIn", { next }), 303);
		}
	}
	if (isRatingIntent(intent)) {
		const result = await changeRatings(services, form, lang, { work: item.id }, here);
		return result.response ?? refuse(result.errors);
	}
	if (!user) throw redirect(pagePath("signIn", { next: here }), 303);

	const ownUse = async () => (await repository.usesOf(item.id)).find((use) => use.by === user.id);

	switch (intent) {
		case "revise": {
			const parsed = parseForm(z.object({ lang: languageChoice, text: paragraphs(limits.message, "error.message.empty") }), form);
			if (parsed.errors) return refuse(parsed.errors);
			const result = await attempt(async () => {
				await checkRate(services, "message");
				await repository.editMessage(text("message"), parsed.value.text, textLanguage(parsed.value.lang, parsed.value.text));
			});
			return result.error ? refuse({ text: result.error }) : redirect(`${here}#message-${encodeURIComponent(text("message"))}`, 303);
		}
		case "reply": {
			if (isPeople(item.type)) throw data(null, { status: 403 });
			const parsed = parseForm(
				z.object({ lang: languageChoice, text: paragraphs(limits.message, "error.message.empty") }), form,
			);
			if (parsed.errors) return refuse(parsed.errors);
			const result = await attempt(async () => {
				await checkRate(services, "message");
				return repository.addMessage(item.id, { taskId, parentId: parent || undefined, text: parsed.value.text, lang: textLanguage(parsed.value.lang, parsed.value.text) ?? lang });
			});
			if (!result.error) {
				if (draftId) session.clearContribution();
				session.finishWriting(writing);
			}
			return result.error ? refuse({ text: result.error }) : done("replied", `#message-${result.value}`);
		}
		case "report": {
			const reason = paragraphs(LIMITS.reportReason).safeParse(text("reason"));
			const result = await attempt(async () => {
				await checkRate(services, "report");
				return repository.report(text("message"), reason.data ?? "");
			});
			return result.error ? refuse({ form: result.error }) : done("reported", "#discussion");
		}
		case "unsay": {
			const result = await attempt(async () => {
				await checkRate(services, "message");
				return repository.deleteMessage(text("message"));
			});
			return result.error ? refuse({ form: result.error }) : done("unsaid", "#discussion");
		}
		case "use": {
			const parsed = parseForm(z.object({ lang: languageChoice, text: paragraphs(limits.message) }), form);
			if (parsed.errors) return refuse(parsed.errors);
			const { text: review, lang: written } = parsed.value;
			const result = await attempt(async () => {
				await checkRate(services, "message");
				// Once the use is said, its own link changes the domain: an old form must not bring it back.
				const former = await ownUse();
				await repository.declareUse(item.id, {
					text: review, lang: textLanguage(written, review) ?? lang, domain: former ? former.domain : text("domain") || null,
				});
			});
			if (!result.error) {
				if (draftId) session.clearContribution();
				session.finishWriting(intent + ":" + item.id);
			}
			return result.error ? refuse({ form: result.error }) : done("used", "#reviews");
		}
		case "call_reviews": {
			const wanted = text("wanted") === "yes";
			const result = await attempt(async () => {
				await checkRate(services, "edit");
				await repository.ratings.call(item.id, wanted);
			});
			return result.error ? refuse({ form: result.error }) : done(wanted ? "reviews_called" : "edited", "#reviews");
		}
		case "domain": {
			const result = await attempt(async () => {
				await checkRate(services, "edit");
				// Taken back from another tab: showing a domain must not publish the use again.
				if (!(await ownUse())) throw new DomainError("error.use.unknown");
				await repository.declareUse(item.id, { text: "", lang, domain: text("domain") || null });
			});
			return result.error ? refuse({ form: result.error }) : done("used", "#reviews");
		}
		case "withdraw": {
			const result = await attempt(async () => {
				await checkRate(services, "message");
				await repository.withdrawUse(item.id);
			});
			return result.error ? refuse({ form: result.error }) : done("withdrawn", "#reviews");
		}
		case "unlink": {
			const result = await changeRelation(services, item.id, form);
			return result.error ? refuse({ form: result.error }) : text("link").startsWith("part_of:") ? done("section_removed") : done("unlinked", place);
		}
		case "solve": {
			const result = await attempt(async () => {
				await checkRate(services, "link");
				await repository.addLink({ from: text("solution"), verb: "solves", to: target, origin: "declared" });
			});
			return result.error ? refuse({ form: result.error }) : done("solution_added", place ? "?expand=solutions-" + target + place : "#solutions");
		}
		case "add_section":
		case "join_build": {
			const [section, build] = intent === "add_section" ? [text("request"), item.id] : [item.id, text("build")];
			const result = await attempt(async () => {
				await checkRate(services, "link");
				await repository.addLink({ from: section, verb: "part_of", to: build, origin: "declared" });
			});
			return result.error ? refuse({ form: result.error }) : done("section_added", intent === "add_section" ? `#section-${section}` : "");
		}
		case "task": {
			const result = await attempt(async () => {
				await checkRate(services, "edit");
				await repository.checkTask(target, { place: Number(text("place")), label: text("label"), done: text("done") === "yes" });
			});
			return result.error ? refuse({ form: result.error }) : redirect(here + (place ? "?expand=tasks-" + target + place : "#todo"), 303);
		}
		case "add_task":
		case "section": {
			const page = (await repository.getItems([target])).get(target);
			if (!page?.isMissing) throw data(null, { status: 404 });
			const written = isLang(form.get("lang")) ? form.get("lang") as typeof lang : editedLang(lang, page);
			const fieldLimits = written === page.text.lang ? limits : translationLimits(limits);
			let fields: Partial<ItemFields>;
			if (intent === "add_task") {
				const parsed = parseForm(z.object({ label: line(limits.goal, "error.task.empty") }), form);
				if (parsed.errors) return refuse({ form: parsed.errors.label ?? { key: "error.task.empty" } });
				const todo = [withCurrent(page, written, {}).todo.trimEnd(), "- " + parsed.value.label].filter(Boolean).join("\n");
				if (todo.length > fieldLimits.listField) return refuse({ form: { key: "error.task.long" } });
				fields = { todo };
			} else {
				const parsed = parseForm(z.object({
					summary: paragraphs(fieldLimits.summary, "error.summary.required"), goal: line(fieldLimits.goal), todo: paragraphs(fieldLimits.listField),
				}), form);
				if (parsed.errors) return refuse(parsed.errors);
				// Only what this person changed is saved: someone else may have edited the rest.
				const shown = text("shown").split(" ");
				fields = Object.fromEntries(Object.entries(parsed.value).filter(([name]) => !shown.includes(`${name}:${mark(text(name))}`)));
				if (Object.keys(fields).length === 0) return refuse({ form: { key: "error.edit.nothing" } });
			}
			const result = await attempt(async () => {
				await checkRate(services, "edit");
				await repository.editText(target, written, fields);
			});
			if (result.error) return refuse({ form: result.error });
			return intent === "section" ? done("edited", place) : redirect(here + (place ? "?expand=tasks-" + target + place : "#todo"), 303);
		}
		case "backdrop":
		case "unpaint": {
			if (item.type !== "build") throw data(null, { status: 404 });
			const previous = z.uuid().safeParse(form.get("previous")).data ?? null;
			const file = form.get("backdrop");
			const result = await attempt(async () => {
				await checkRate(services, "edit");
				if (intent === "unpaint") return repository.backdrops.save?.(item.id, previous, null);
				if (!(file instanceof File && file.size)) throw new DomainError("error.backdrop");
				return repository.backdrops.save?.(item.id, previous, cleanBackdrop(new Uint8Array(await file.arrayBuffer())));
			});
			return result.error ? refuse({ form: result.error }) : done("backdrop_changed");
		}
		case "finish":
		case "reopen": {
			const result = await attempt(async () => {
				await checkRate(services, "edit");
				await repository.moveStage(target, intent === "finish" ? { to: "closed", outcome: "solved" } : { to: "open" });
			});
			return result.error ? refuse({ form: result.error }) : done(intent === "finish" ? "section_closed" : "reopened", place);
		}
		case "need": {
			const result = await attempt(async () => {
				await checkRate(services, "link");
				await repository.addLink({ from: text("project"), verb: "needs", to: item.id, origin: "declared" });
			});
			return result.error ? refuse({ project: result.error }) : done("needed");
		}
		case "confirm": {
			const result = await attempt(() => repository.confirmUse(text("project"), item.id));
			return result.error ? refuse({ project: result.error }) : done("confirmed");
		}
		case "claim": {
			const result = await attempt(() => repository.claim(item.id));
			return result.error ? refuse({ form: result.error }) : done("claimed");
		}
		case "link": {
			const result = await changeRelation(services, item.id, form);
			// Back to the part of the page that now shows it.
			const shown = item.type === "project" && text("choice") === "out:needs" ? "#needs" : "#links";
			return result.error ? refuse({ form: result.error }) : done("linked", shown);
		}
		default:
			return refuse({ form: { key: "error.choice" } });
	}
}

function TranslationNote({ text }: { text: Route.ComponentProps["loaderData"]["text"] }) {
	const { lang, t } = useTexts();
	if (text.state === "original") return null;
	if (text.state === "pending") {
		return (
			<p className="meta">
				{t("translation.written", { lang: languageName(lang, text.from) })}, {t("translation.pending")}
			</p>
		);
	}
	return <OriginalSwitch from={text.from} provenance={text.provenance} />;
}

function Facts({ item, facts, viewer }: Pick<Route.ComponentProps["loaderData"], "item" | "facts" | "viewer">) {
	const { ago, date, lang, t, plural } = useTexts();
	const isWork = item.type === "project" || isResource(item.type);
	const owner = facts.githubOwner?.toLowerCase();
	// The same account is not written twice: once for the repository, once for the person.
	const ownerShown = facts.members.some(({ visible, handle }) => visible && owner && handle?.toLowerCase() === "@" + owner);
	return (
		<table className={`facts tone-${toneOf(item)}`}>
			<caption className="visually-hidden">{t("facts.caption")}</caption>
			<tbody>
				{facts.stage && facts.stage.name !== "request" && facts.stage.name !== "build" && (
					<tr>
						<th scope="row">{t("facts.state")}</th>
						<td><a className="standing" href={facts.stage.href}><StageIcon name={facts.stage.name} size={18} /> {facts.stage.text}</a></td>
					</tr>
				)}
				{facts.movedUrl && (
					<tr><th scope="row">{t("facts.moved_to")}</th><td><ExternalLink href={facts.movedUrl} /></td></tr>
				)}
				{facts.offers.length > 0 && <tr><th scope="row">{t("facts.offers")}</th><td className="categories">
					{facts.offers.map(value => <a key={value} className={`category ${value}`} href={pagePath("projects", { type: value })}>{t(`type.${value}`)}</a>)}
				</td></tr>}
				{facts.url && (
					<tr>
						<th scope="row">{t(isPeople(item.type) ? "profile.contact" : item.type === "standard" ? "facts.official" : facts.repository ? "facts.repository" : "facts.url")}</th>
						<td>
							{isWork && facts.repository
								? <WebLink href={facts.url} className="address" title={facts.repository}>{facts.githubOwner && <NetworkIcon site="GitHub" />}{facts.repository.split("/").at(-1)}</WebLink>
								: <ExternalLink href={facts.url} />}
						</td>
					</tr>
				)}
				{isWork && facts.githubOwner && !ownerShown && (
					<tr>
						<th scope="row">{t(facts.github?.organization ? "facts.github_org" : "facts.github_owner")}</th>
						<td><ExternalLink href={`https://github.com/${facts.githubOwner}`} /></td>
					</tr>
				)}
				{facts.github?.homepage && (
					<tr><th scope="row">{t("facts.github_home")}</th><td><ExternalLink href={facts.github.homepage} /></td></tr>
				)}
				{facts.github && (
					<tr>
						<th scope="row">{t("facts.activity")}</th>
						<td>
							{facts.github.language && <>{facts.github.language} · </>}
							{plural("count.stars", facts.github.stars)} · {t("count.last_commit")}{" "}
							<time dateTime={facts.github.pushedAt} title={date(facts.github.pushedAt)}>{ago(facts.github.pushedAt)}</time>
						</td>
					</tr>
				)}
				{facts.builds.length > 0 && (
					<tr><th scope="row">{t(facts.builds.length === 1 ? "stage.build" : "nav.builds")}</th><td><ItemSeries items={facts.builds} /></td></tr>
				)}
				{item.type === "build" && <tr>
					<th scope="row"><a href="#experts">{t("expert.title")}</a></th>
					<td><a href="#experts" aria-label={t("expert.title") + " · " + facts.experts}>{facts.experts}</a></td>
				</tr>}
				{item.missing && <tr>
					<th scope="row">{t("solution.list")}</th>
					<td>{facts.solutionCount ? <a href="#solutions">{facts.solutionCount}</a> : 0}</td>
				</tr>}
				{facts.neededBy.length > 0 && (
					<tr>
						<th scope="row">{t("facts.needed_by")}</th>
						<td>
							<ItemSeries items={facts.neededBy.slice(0, 3)} more={facts.neededBy.length > 3 &&
								<details className="more-requesters">
									<summary>{plural("count.more_projects", facts.neededBy.length - 3)}</summary>
									<ItemSeries items={facts.neededBy.slice(3)} />
								</details>} />
						</td>
					</tr>
				)}
				{facts.usedBy.length > 0 && (
					<tr>
						<th scope="row">{t("facts.used_by")}</th>
						<td>
							<ItemSeries items={facts.usedBy} />
						</td>
					</tr>
				)}
				{facts.topics.length > 0 && (
					<tr>
						<th scope="row">{t(facts.topics.length === 1 ? "facts.topic" : "facts.topics")}</th>
						<td><TopicLabels topics={facts.topics} /></td>
					</tr>
				)}
				{(isWork || item.type === "build") && ROLES.map(role => {
					const members = facts.members.filter(m => m.role === role && m.visible && (m.ref || m.handle));
					return members.length > 0 && <tr key={role}>
						<th scope="row">{t(role === "owner" ? "team.owner" : role === "maintainer" ? "team.maintainers" : "team.contributors")}</th>
						<td>{members.map(m => <div key={m.id}><MemberName member={m} /></div>)}</td>
					</tr>;
				})}
				{isWork && !facts.managed && (
					<tr>
						<th scope="row">{t("facts.maintained_by")}</th>
						<td>
							{t("facts.nobody")}
							{viewer?.canClaim && (
								<form method="post">
									<CsrfField />
									<input type="hidden" name="intent" value="claim" />
									<button className="as-link">{t("facts.claim")}</button>
								</form>
							)}
						</td>
					</tr>
				)}
				{isWork && !item.missing && (
					<tr>
						<th scope="row">{t("facts.license")}</th>
						<td>{facts.license ? licenseText(lang, facts.license) : t("facts.license_unknown")}</td>
					</tr>
				)}
			</tbody>
		</table>
	);
}

export default function ItemPage({ loaderData, actionData }: Route.ComponentProps) {
	const { lang, t, plural } = useTexts();
	const shell = useShell();
	const signedIn = Boolean(shell?.user);
	const {
		item, picture, completeProfile, tabs, text, facts, viewer, assistant, needs, works, sentences, messages, linking, limits, issues,
	} = loaderData;
	const failed = (intent: string): ItemActionResult | undefined => actionData?.intent === intent
		? actionData : loaderData.draft?.intent === intent ? { intent, values: loaderData.draft, errors: {} } : undefined;
	const seen = new Set([item.id]);
	// The original links the names it mentions first too. It takes the place of the translation.
	const [before, seenBefore] = [text.original, new Set([item.id])];
	const listBefore = (name: "already" | "todo") => {
		if (!before?.[name] || before[name] === text[name].lines) return null;
		return name === "todo" && item.missing
			? <Tasks ids={loaderData.taskIds} href={tabs.page} target={item.id} todo={before.todo} lang={text.from} names={text.names}
				seen={seenBefore} canEdit={false} limit={limits.goal} />
			: <Markdown list value={before[name]} names={text.names} seen={seenBefore} />;
	};
	const textLang = text.state === "pending" ? text.lang : undefined;
	const isBuild = item.type === "build";
	const hasFacts = item.missing || isBuild || item.type === "project" || isResource(item.type) || facts.url || facts.topics.length > 0;
	const isProject = item.type === "project";
	const asksHelp = !viewer?.manage && !item.missing && !isPeople(item.type) && item.type !== "standard" && !isBuild;
	const canSpecialise = viewer?.manage && isProject && !(text.already.lines.length && text.todo.lines.length);
	const canOpen = !item.missing && !isBuild && !isPeople(item.type) && facts.url;
	const { rated } = loaderData;
	const ownRating = rated?.ratings.find((one) => one.mine);
	const showsRatings = rated && (rated.open || rated.ratings.length > 0 || rated.owns);
	const canUse = !loaderData.reviews?.mine?.declared && loaderData.reviews?.mine;
	const translation = (text.summary || text.body || text.already.lines || text.todo.lines || item.titleLang) &&
		text.state !== "original" && <div className="page-tools"><TranslationNote text={text} /></div>;
	const taskError = (failed("task") ?? failed("add_task"))?.errors.form;
	const openTasks = () => <Translated ofPage from={text.from} original={listBefore("todo")}>
		{item.missing
			? <Tasks ids={loaderData.taskIds} href={tabs.page} target={item.id} todo={text.todo.lines} names={text.names} lang={text.todo.lang} seen={seen} canEdit={loaderData.canTick} limit={limits.goal} error={taskError} />
			: <Markdown list value={text.todo.lines} names={text.names} lang={text.todo.lang} seen={seen} />}
	</Translated>;
	const showsTasks = item.missing && (text.todo.lines.length > 0 || loaderData.canTick);
	const details = (text.already.lines.length > 0 || showsTasks) && <div className="pair">
		{text.already.lines.length > 0 && (
			<section>
				<h2>{t(isProject ? "field.strength" : "item.already")}</h2>
				<Translated ofPage from={text.from} original={listBefore("already")}>
					<Markdown list value={text.already.lines} names={text.names} lang={text.already.lang} seen={seen} />
				</Translated>
			</section>
		)}
		{showsTasks && (
			<section>
				<h2 id="todo">{t("item.todo")}</h2>
				{openTasks()}
			</section>
		)}
	</div>;
	const discussion = tabs.messageCount !== null && <Discussion
		readOnly={isPeople(item.type)} revision={failed("revise")}
		messages={messages} replyTo={loaderData.replyTo} here={tabs.page + (loaderData.task ? "?task=" + loaderData.task.id : "")} limit={limits.message} failed={failed("reply")}
		reportError={(failed("report") ?? failed("unsay"))?.errors.form}
	/>;
	if (loaderData.task) return <>
		<nav className="path" aria-label={t("task.path")}>
			{loaderData.partOf && <><ItemLink item={loaderData.partOf.ref} /> / </>}
			<ItemLink item={item} />
		</nav>
		<h1 className="task-title">{loaderData.task.title}</h1>
		<div data-item={loaderData.task.id}>{discussion}</div>
	</>;
	const title = <ItemHeading item={item} picture={picture} heading={loaderData.heading}
		original={before && before.title !== item.title ? { title: before.title, from: text.from } : null} />;
	return (
		<>
			<ItemTabs tabs={tabs} current="page" />
			{isBuild ? <header className={loaderData.backdrop ? "build-head with-backdrop" : "build-head"}>
				{loaderData.backdrop && <div className="backdrop"><img src={loaderData.backdrop} alt="" /></div>}
				<div className="head-text">
					{title}
					<Feedback item={item} detail manage={viewer?.manage} />
					{loaderData.buildTeam && <BuildTeam {...loaderData.buildTeam} error={(failed("backdrop") ?? failed("unpaint"))?.errors.form} />}
				</div>
			</header> : title}
			{loaderData.partOf && (
				<div className="part-of">
					<span>{t("build.part_of")} <ItemLink item={loaderData.partOf.ref} /></span>
					{loaderData.partOf.link && (
						<form method="post">
							<CsrfField />
							<input type="hidden" name="intent" value="unlink" />
							<input type="hidden" name="link" value={`part_of:${loaderData.partOf.link}`} />
							<button className="as-link">{t("build.remove")}</button>
						</form>
					)}
				</div>
			)}
			{facts.proof && <p className="proof">{loaderData.reviews?.users.length || loaderData.reviews?.reviews.length ? <a href="#reviews">{facts.proof}</a> : facts.proof}</p>}
			{!isBuild && <Feedback item={item} detail manage={viewer?.manage && !item.missing} />}
			<div className="item" data-item={item.id}>
				<div className="item-text">
					<ErrorText error={failed("claim")?.errors.form} />
					{loaderData.imageVersion && <ItemImage id={item.id} version={loaderData.imageVersion} title={item.title} />}
					<Translated ofPage from={text.from} original={(before?.summary || before?.body) &&
						<PageDescription text={before} names={text.names} lead={before.title} seen={seenBefore} />}>
						<PageDescription text={text} names={text.names} lang={textLang} lead={item.title} seen={seen} />
					</Translated>
					{text.goal.text && <p className="goal"><b>{t("field.goal")}</b> <Translated ofPage inline from={text.from}
						original={before?.goal !== text.goal.text && before?.goal}><span lang={text.goal.lang}>{text.goal.text}</span></Translated></p>}
					{!text.already.lines && !text.todo.lines && translation}
					{completeProfile && (
						<p>
							<a className="button primary" href={completeProfile}>
								{t("profile.complete")}
							</a>
						</p>
					)}
					{loaderData.contact && (
						<p className="row">
							<a className="gesture" href={signedIn ? loaderData.contact : pagePath("signIn", { next: loaderData.contact })}><StageIcon name="talk" size={17} /> {t("profile.write")}</a>
						</p>
					)}
					{!text.summary && !text.body && !completeProfile && !picture && <p className="empty">{t("item.no_text")}</p>}
					{(canOpen || canUse || asksHelp || issues) && (
						<div className="open-row" id={canUse ? "use" : undefined}>
							{canOpen && <WebLink className={viewer?.toConfirm.length ? "button" : "button primary"} href={canOpen}>
								{facts.githubOwner && <NetworkIcon site="GitHub" />}
								{t(facts.repository ? "item.open_repository" : item.type === "standard" ? "item.open.standard" : "item.open.project")}
							</WebLink>}
							{canUse && <ReviewForm here={tabs.page} mine={canUse} limit={limits.message} failed={failed("use")} />}
							{asksHelp && <a className="gesture" href="#reply"><StageIcon name="talk" size={17} /> {t("item.offer")}</a>}
							{issues && <WebLink className="gesture" href={issues}><StageIcon name="tasks" size={17} /> {t("item.issues")}</WebLink>}
						</div>
					)}
					{loaderData.survey && <SurveyLinks survey={loaderData.survey} here={tabs.page} closed={item.stage==="closed"}/>}
					{item.stage === "request" && <RequestActions request={item.id} here={tabs.page} viewer={viewer} offering={loaderData.offering}
						offerError={failed("solve")?.errors.form} count={facts.neededCount} error={failed("need")?.errors.project}
						removal={failed("unlink")?.values.place ? failed("unlink")?.errors.form : undefined} joinError={failed("join_build")?.errors.form} />}
					{(loaderData.solutions.length > 0 || loaderData.held.length > 0) && <section className="offered">
						<h2 id="solutions">{t("solution.list")}</h2>
						{loaderData.solutions.length > 0 && <SolutionList solutions={loaderData.solutions} />}
						{loaderData.held.map(p => <p className="held-project" key={p.id}>
							<a href={"/pending/" + p.id}>{p.title}</a> · {t("drafts.waiting")}
						</p>)}
					</section>}
					{loaderData.experts && <ExpertSection here={tabs.page} data={loaderData.experts} manage={!!tabs.manage} closed={item.stage === "closed"} />}
					{loaderData.sections && <BuildSections expanded={loaderData.expanded} build={item.id} here={tabs.page} sections={loaderData.sections} toGather={loaderData.toGather}
						canArrange={loaderData.canArrange} limits={limits} offering={loaderData.offering} current={loaderData.currentSection} failed={actionData} />}
					{viewer && viewer.toConfirm.length > 0 && (
						<ConfirmUse item={item} projects={viewer.toConfirm} error={failed("confirm")?.errors.project} />
					)}
					{item.missing && <div className="item-more request-details">{details}{details && translation}{discussion}</div>}
				</div>
				{(hasFacts || loaderData.mentions.length > 0) && <div className="item-side">
					{hasFacts && <Facts item={item} facts={facts} viewer={viewer} />}
					{loaderData.sections && <nav className="section-index" aria-label={t("build.index")}>
						<h2>{plural("build.sections", loaderData.sections.length)}</h2>
						<ul>
							{loaderData.sections.map(({ ref }) => <li key={ref.id}>
								<a href={`#section-${ref.id}`} lang={ref.titleLang ?? undefined}>{ref.title}</a>
							</li>)}
						</ul>
					</nav>}
					{assistant && (
						<details className="fill-in assistant">
							<summary>{t("writing.title")}</summary>
							<TextToCopy>{assistant.message}</TextToCopy>
							<p className="meta">
								<a href={assistant.text}>{t("assistant.text")}</a>
							</p>
						</details>
					)}
					<MentionList kind="pages" items={loaderData.mentions.filter(m => !m.discussion).map(m => m.ref)} />
					<MentionList kind="discussions" items={loaderData.mentions.filter(m => m.discussion).map(m => m.ref)} />
				</div>}
				<div className="item-more">
					{!item.missing && details}
					{!item.missing && details && !text.todo.lines && translation}
					{((!item.missing && text.todo.lines.length > 0) || canSpecialise) && (
						<section>
							<h2 id="contribute">{t("item.contribute")}</h2>
							{!item.missing && text.todo.lines.length > 0 && (
								<>
									{openTasks()}
									{translation}
								</>
							)}
							{canSpecialise && <p><a className="gesture" href={`${tabs.edit}#already`}><StageIcon name="add" size={17} /> {t("item.add_strength")}</a></p>}
						</section>
					)}
					{(needs.length > 0 || viewer?.askFor) && (
						<section>
							<h2 id="needs">{t("item.needs")}</h2>
							<ItemList listed entries={needs} empty={t("item.needs_empty")} />
							{viewer?.askFor && (
								<p>
									<a className="gesture" href={viewer.askFor}>
										<StageIcon name="add" size={17} /> {t("item.ask")}
									</a>
								</p>
							)}
						</section>
					)}
					{works.length > 0 && (
						<section>
							<h2 id="works">{t("item.works")}</h2>
							<ItemList entries={works} />
						</section>
					)}
					{loaderData.blockedReview && loaderData.draft && (
						<form method="post" className="stack" id="use">
							<CsrfField />
							<input type="hidden" name="intent" value="use" />
							<p>{loaderData.blockedReview}</p>
							<Markdown value={loaderData.draft.text ?? ""} />
							<DiscardDraft id={loaderData.draft.draft} />
						</form>
					)}
					{loaderData.draft?.intent === "rate" && rated && !rated.canRate && <BlockedRating here={tabs.page} draft={loaderData.draft}
						reason={rated.isOnTeam ? "error.rating.own" : "error.rating.closed"} />}
					{showsRatings && <section className="reviews">
						<h2 id="reviews">{t("review.title")}</h2>
						<ErrorText error={failed("unrate")?.errors.rating ?? failed("share_rating")?.errors.rating ?? failed("call_reviews")?.errors.form} />
						<RatingSummary ratings={rated.ratings} />
						{!rated.ratings.length && rated.open && <p className="empty">{t("rate.none")}</p>}
						<RatingList ratings={rated.ratings} here={tabs.page} owner={rated.owns} />
						{(rated.open ? rated.manages : rated.owns) && <form method="post" className="call-reviews">
							<CsrfField />
							<input type="hidden" name="wanted" value={rated.open ? "no" : "yes"} />
							<button name="intent" value="call_reviews" className={rated.open ? "as-link" : undefined}>{t(rated.open ? "rate.stop" : "rate.ask")}</button>
						</form>}
						{rated.canRate && <RatingForm here={tabs.page} limit={limits.message} failed={failed("rate")} mine={ownRating}
							expert={rated.asksExpert ? t("rate.expert.project") : null} />}
					</section>}
					{loaderData.reviews && <Reviews titled={!showsRatings}
						data={loaderData.reviews} here={tabs.page} limit={limits.message} signedIn={signedIn}
						failed={failed("use")} revision={failed("revise")} error={(failed("domain") ?? failed("withdraw") ?? (loaderData.reviews.mine?.reviewed === false ? undefined : failed("use")))?.errors.form}
					/>}
					{!item.missing && !isBuild && (sentences.length > 0 || signedIn) && <h2 id="links">{t("item.links")}</h2>}
					{!item.missing && sentences.length > 0 && (
						<ul className="relations">
							{sentences.map(({ verb, others }) => (
								<li key={verb}>
									<span className="subject" lang={item.titleLang ?? undefined}>
										{item.title}
									</span>{" "}
									{verbBefore(lang, verb, others[0]?.title ?? "")}
									<ItemSeries items={others} tags />.
								</li>
							))}
						</ul>
					)}
					{linking && <LinkForm here={item} linking={linking} error={(failed("link") ?? failed("unlink"))?.errors.form} />}
					{!item.missing && discussion}

				</div>
			</div>
		</>
	);
}

function SurveyLinks({survey,here,closed}:{survey:import("~/lib/domain/surveys").SurveyPage;here:string;closed:boolean}) {
	const {t}=useTexts();
	const path=here+"/survey";
	if (!survey.manager && !survey.open && !survey.publish || closed && !survey.exists) return null;
	return <div className="row survey-links">
		{survey.open && (survey.answered ? <span className="meta">{t("expert.answered")}</span> :
			<a href={path}>{t("expert.respond")}</a>)}
		{survey.publish && <a href={path+"/public"}>{t("expert.survey_public")}</a>}
		{survey.manager && !closed && <a href={path+"/edit"}>{t(survey.exists ? "expert.edit_survey" : "expert.create_survey")}</a>}
		{survey.manager && survey.exists && <a href={path+"/full"}>{t("expert.survey_full")}</a>}
	</div>;
}
