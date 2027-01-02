import { LIMITS } from "~/lib/domain/limits";
import { isbot } from "isbot";
import { MentionList } from "~/components/mention-list";
import { MemberName } from "~/components/team";
import { ROLES } from "~/lib/domain/team";
import { Feedback } from "~/components/feedback";
import { data, redirect } from "react-router";
import { z } from "zod";
import { AlsoNeeded, ConfirmUse } from "~/components/item-actions";
import { DiscardDraft, ErrorText } from "~/components/forms";
import { Discussion } from "~/components/discussion";
import { ItemImage } from "~/components/item-image";
import { ItemHeading, ItemTabs } from "~/components/item-tabs";
import { ExternalLink, ItemLink, ItemList, ItemSeries, NetworkIcon } from "~/components/items";
import { Markdown, PageDescription } from "~/components/markdown";
import { ReviewForm, Reviews } from "~/components/reviews";
import { LinkForm } from "~/components/link-form";
import { OriginalSwitch, Translated } from "~/components/original";
import { StageIcon } from "~/components/stage-icon";
import { CsrfField, TextToCopy, TopicLabels, useShell, useTexts, WebLink } from "~/components/shell";
import { picturePath } from "~/lib/domain/drawings";
import { openIssues, repositoryPath } from "~/lib/domain/mentions";
import { allFields, byInterest, byVisits } from "~/lib/domain/search";
import { DomainError } from "~/lib/domain/errors";
import { stageOf } from "~/lib/domain/stages";
import { acceptsImage, isPeople, isResource, isUsable, type ItemType } from "~/lib/domain/types";
import {
	attempt, checkRate, type FormErrors, paragraphs, parseForm, readForm,
	typedValues, languageChoice, textLanguage,
} from "~/lib/http/forms";
import { tagRefs } from "~/lib/domain/tags";
import { requestLang } from "~/lib/http/lang";
import { formatAgo, formatDate, formatNumber, languageName, licenseText, t, verbBefore } from "~/lib/i18n/messages";
import { communityPath, itemPath, itemTextPath, messagesPath, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import type { Flash } from "~/lib/session/session";
import {
	isBareProfile, itemAlternates, itemCrumbs, itemJsonLd, itemTabs, lookupNames, requireItem, stageRights,
} from "~/lib/views/item-page";
import { changeRelation } from "~/lib/http/relations.server";
import { linkProposals, removableLinks } from "~/lib/views/links-view";
import { pageInfo } from "~/lib/views/page";
import { projectMatches } from "~/lib/views/solutions";
import { assistantMessage, linkedItems, surroundings } from "~/lib/views/plain-text";
import { communityRef, firstWritten, itemRef, listEntry, localize, proofText, stageText, toneOf } from "~/lib/views/present";
import { markdownText } from "~/lib/views/markdown";
import { namesIn, resolve } from "~/lib/views/rich-text";
import type { Route } from "./+types/item";

/** How many pages of the same communities are shown. */
const NEIGHBOURS = 5;
const NEWEST = 15;
/** Their items get a list of their own. */
const LISTED_VERBS: ReadonlySet<string> = new Set(["verb.needs.out", "verb.maintained_by.in"]);

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { repository, user, origin, limits, session } = getServices(context);
	const item = await requireItem(repository, lang, params.slug);
	if (new URL(request.url).searchParams.has("team")) throw redirect(itemPath(lang, item.slugs[lang], "manage") + "#team");
	// A profile also shows the communities that the person joined.
	const joined = item.type === "person" && item.verified ? await repository.spacesOf(item.createdBy).catch(() => []) : [];
	// Count browser navigations, never social previews, Markdown, prefetch or form submissions.
	const headers = request.headers;
	const visit = !isPeople(item.type) && request.method === "GET" && headers.get("Sec-Fetch-Dest") === "document"
		&& !/prefetch|prerender/i.test([headers.get("Sec-Purpose"), headers.get("Purpose")].join(" "))
		&& !isbot(headers.get("User-Agent") ?? "");
	const [links, messages, spaces, maintained, reported, imageVersion, team, visits, nearby, uses, myDomain, mentions, votes] = await Promise.all([
		repository.linksOf([item.id]),
		repository.messagesOf(item.id),
		repository.spaces([...new Set([...item.spaces, ...joined])]),
		user ? repository.maintainedItems() : [],
		user ? repository.reportedMessages() : new Set<string>(),
		acceptsImage(item) ? repository.images?.version(item.id) : null,
		item.managed ? repository.team(item.id) : [],
		visit ? repository.visit(item.id).catch(() => null) : null,
		isPeople(item.type) ? [] : Promise.all(item.spaces.map((space) => repository.listItems({ space, newest: NEWEST }))).catch(() => []),
		isUsable(item) ? repository.usesOf(item.id).catch(() => []) : [],
		user && isUsable(item) ? repository.myDomain().catch(() => null) : null,
		repository.mentionsOf(item.id),
		isPeople(item.type) ? null : repository.messageVotes(item.id).catch(() => null),
	]);
	if (item.stats && visits != null) item.stats.visits = visits;
	const items = await repository.getItems([...(item.solutions ?? []), ...mentions.map(m => m.itemId), ...links.flatMap((link) => [link.from, link.to]), ...team.flatMap(m => m.profile ?? [])]);
	const profiles = await repository.profiles([...[...messages, ...uses].map((one) => one.by), ...(isPeople(item.type) || item.isMissing ? [item.createdBy] : [])]);
	const authors = await repository.getItems([...profiles.values()].flatMap((one) => one.itemId ?? []));

	const creator = isPeople(item.type) ? profiles.get(item.createdBy) : undefined;
	const owner = creator?.itemId === item.id ? creator : undefined;
	const passage = localize(lang, item.text);
	const conversation = messages.map((message) => ({ message, passage: localize(lang, message.text) }));
	const written = allFields(item).flatMap((f) => [f.title, f.summary, f.body, f.already, f.todo]);
	const lookup = await lookupNames(repository, lang, [
		...written,
		...conversation.flatMap((one) => [one.passage.fields.text, one.passage.original?.text ?? ""]),
	]);

	const around = surroundings(lang, item, links, items, spaces, team);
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
			verified: !!author?.verified, href: author ? itemPath(lang, author.slugs[lang]) : null,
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
			verified: author.verified, authorHref: author.href, domain: uses.find((use) => use.messageId === message.id)?.domain ?? null,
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
	// The same subject, without what the page already links to.
	const known = new Set([item.id, ...links.flatMap((link) => [link.from, link.to])]);
	const neighbours = byInterest([...new Map(nearby.flat().map((one) => [one.id, one])).values()])
		.filter((one) => !isPeople(one.type) && !known.has(one.id)).slice(0, NEIGHBOURS);
	const draft = session.contribution(item.id);
	// Whoever the team keeps hidden stays out of what search engines read.
	const maintainers = (item.managed
		? team.flatMap((member) => (member.visible && member.role !== "contributor" && member.profile ? items.get(member.profile) ?? [] : []))
		: around.maintainers).map((one) => ({ name: itemRef(lang, one).title, href: itemPath(lang, one.slugs[lang]), organization: one.type === "organization" }));
	const paramsForReply = new URL(request.url).searchParams;
	const replyTo = paramsForReply.get("replyTo");
	const query = item.isMissing && stage !== "closed" ? paramsForReply.get("propose")?.trim().slice(0, limits.query) ?? "" : "";
	const proposed = item.isMissing && stage !== "closed" && (paramsForReply.get("solution") || draft?.solution);
	const project = proposed && /^[\w-]{1,100}$/.test(proposed) ? (await repository.getItems([proposed])).get(proposed) : null;
	const solution = project && isUsable(project) && !project.outcome ? {
		id: project.id, title: itemRef(lang, project).title,
		text: paramsForReply.has("solution") ? t(lang, "solution.reply", { url: origin + itemPath(lang, project.slugs[lang]) }) : "",
	} : null;
	const onlySpace = spaces.length === 1 && !isPeople(item.type) ? spaces[0] : undefined;
	return {
		page: pageInfo(lang, {
			title, titleLang: passage.lang === lang ? null : passage.lang,
			headTitle: summary && !isPeople(item.type) ? t(lang, "plain.fact", { name: title, value: description }) : undefined,
			description: description || works.map((one) => itemRef(lang, one).title).join(", ") || title,
			noindex: isBareProfile(item, works.length),
			shareImage: { path: preview, alt: title },
			alternates: itemAlternates(item), crumbs: itemCrumbs(lang, item),
			jsonLd: itemJsonLd(lang, item, {
				origin, image: imageVersion ? `/images/${item.id}/${imageVersion}` : owner ? picturePath(owner) : undefined,
				author: maintainers.find(({ href }) => href === authorOf(item.createdBy).href), maintainers,
				communities: spaces.map((space) => space.names[lang]), reviews: said(true), messages: said(false),
			}),
			text: itemTextPath(lang, item.slugs[lang]),
			...(onlySpace ? { community: { slug: onlySpace.slugs[lang], href: communityPath(onlySpace.slugs[lang]) } } : {}),
		}),
		tabs: itemTabs(lang, item, discussion.length, links, user),
		heading: title.includes("@") ? resolve(title, lookup) : null,
		mentions: mentions.flatMap(({ itemId, messageId }) => {
			const source = items.get(itemId);
			if (!source) return [];
			const ref = itemRef(lang, source);
			if (messageId) ref.href += "#message-" + messageId;
			return [{ ref, discussion: !!messageId }];
		}),
		item: itemRef(lang, item),
		solution,
		proposal: { query, projects: await projectMatches(repository, lang, query) },
		imageVersion,
		picture: owner ? picturePath(owner) : null,
		contact: item.verified && owner && owner.id !== user?.id ? messagesPath(lang, owner.id) : null,
		// Someone who just arrived is shown where to say who they are.
		completeProfile: item.id === user?.itemId && !summary && !body ? itemPath(lang, item.slugs[lang], "edit") : null,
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
			stage: stage && { name: stage, text: stageText(lang, item) ?? "", href: itemPath(lang, item.slugs[lang], "history") },
			movedUrl: item.movedUrl,
			url: item.url, repository: repositoryPath(item.url ?? ""), github: item.github, license: item.license ?? item.github?.license,
			githubOwner: item.github?.owner ?? (item.url && openIssues(item.url) ? repositoryPath(item.url)?.split("/")[1] : null),
			solutions: (item.solutions ?? []).flatMap(id => {
				const work = items.get(id);
				return work ? [itemRef(lang, work)] : [];
			}),
			neededBy: neededBy.map((one) => itemRef(lang, one)),
			usedBy: usedBy.map((one) => itemRef(lang, one)),
			neededCount: item.neededBy,
			proof: proofText(lang, item.isMissing ? 0 : item.usedBy, uses),
			managed: !!item.managed,
			members: team.map(m => {
				const person = m.profile && items.get(m.profile);
				return { ...m, ref: person ? itemRef(lang, person) : null };
			}),
			communities: spaces.map((space) => communityRef(lang, space)),
			topics: tagRefs(lang, item.tags, item.tagDetails),
		},
		neighbours: neighbours.map((one) => listEntry(lang, one)),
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
					text: itemTextPath(lang, item.slugs[lang]),
				}
			: null,
		viewer: user && {
			manage: isMine || (!!item.canManage && !isPeople(item.type)),
			openBuild: stageRights(item, links, user, maintained).open,
			openNeed: paramsForReply.has("need"),
			projects: myProjects.length,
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
			askFor: (isMine || item.canManage) && item.type === "project" ? pagePath(lang, "add", { kind: "missing", project: item.id }) : null,
			canClaim: !!user.superadmin && !item.managed && !isPeople(item.type) && item.type !== "standard",
		},
		linking: user && !item.isMissing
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
		messages: discussion,
		replyTo: replyTo && discussion.some(message => message.id === replyTo && !message.parentId) ? replyTo : null,
		draft,
		blockedReview: draft?.intent === "use" && (isOnTeam || myUse?.messageId)
			? t(lang, isOnTeam ? "error.use.own" : "error.use.reviewed") : null,
		// The people who look after a page only see this once someone wrote something.
		reviews: isUsable(item) && (uses.length > 0 || !isOnTeam) ? {
			reviews,
			users: uses.filter((use) => !use.messageId).map((use) => {
				const { name, href, verified } = authorOf(use.by);
				return { id: use.by, name, href, verified, domain: use.domain };
			}),
			mine: !isOnTeam
				? { declared: !!myUse, reviewed: !!myUse?.messageId, domain: myDomain, isShown: !!myUse?.domain }
				: null,
		} : null,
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
	const form = await readForm(request, services);
	const item = await requireItem(repository, lang, params.slug, undefined, 307);
	const here = itemPath(lang, item.slugs[lang]);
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
	const contribution = session.contribution(item.id);
	const draftId = text("draft");
	const parent = intent === "reply" ? text("parent") : "";
	if (parent && !/^[a-zA-Z0-9-]{1,64}$/.test(parent)) throw data(null, { status: 400 });
	const solution = intent === "reply" && !parent ? text("solution") : "";
	if (solution && !/^[a-zA-Z0-9-]{1,100}$/.test(solution)) return refuse({ form: { key: "error.solution" } });
	const writing = (parent ? "reply-" + parent : intent) + ":" + item.id;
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
			const id = await session.saveDraft({ item: item.id, intent, ...(parent && { parent }), ...(solution && { solution }), ...parsed.value });
			if (!id) return refuse({ form: { key: "error.draft" } });
			const next = here + "?draft=" + id + anchor;
			return redirect(pagePath(lang, "signIn", { next }), 303);
		}
	}
	if (!user) throw redirect(pagePath(lang, "signIn", { next: here }), 303);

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
				return repository.addMessage(item.id, { solution: solution || undefined, parentId: parent || undefined, text: parsed.value.text, lang: textLanguage(parsed.value.lang, parsed.value.text) ?? lang });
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
			return result.error ? refuse({ form: result.error }) : done("unlinked");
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
			const place = item.type === "project" && text("choice") === "out:needs" ? "#needs" : "#links";
			return result.error ? refuse({ form: result.error }) : done("linked", place);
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
	const { lang, t } = useTexts();
	const isWork = item.type === "project" || isResource(item.type);
	return (
		<table className={`facts tone-${toneOf(item)}`}>
			<caption className="visually-hidden">{t("facts.caption")}</caption>
			<tbody>
				{facts.stage && (
					<tr>
						<th scope="row">{t("facts.state")}</th>
						<td><a className="standing" href={facts.stage.href}><StageIcon name={facts.stage.name} size={18} /> {facts.stage.text}</a></td>
					</tr>
				)}
				{facts.movedUrl && (
					<tr><th scope="row">{t("facts.moved_to")}</th><td><ExternalLink href={facts.movedUrl} /></td></tr>
				)}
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
				{isWork && facts.githubOwner && (
					<tr>
						<th scope="row">{t(facts.github?.organization ? "facts.github_org" : "facts.github_owner")}</th>
						<td><ExternalLink href={`https://github.com/${facts.githubOwner}`} /></td>
					</tr>
				)}
				{facts.github?.homepage && (
					<tr><th scope="row">{t("facts.github_home")}</th><td><ExternalLink href={facts.github.homepage} /></td></tr>
				)}
				{facts.github?.language && (
					<tr><th scope="row">{t("facts.github_language")}</th><td>{facts.github.language}</td></tr>
				)}
				{facts.github && (
					<>
						<tr>
							<th scope="row">{t("facts.stars")}</th>
							<td>{formatNumber(lang, facts.github.stars)}</td>
						</tr>
						<tr>
							<th scope="row">{t("facts.last_commit")}</th>
							<td>
								<time dateTime={facts.github.pushedAt} title={formatDate(lang, facts.github.pushedAt)}>{formatAgo(lang, facts.github.pushedAt)}</time>
							</td>
						</tr>
					</>
				)}
				{facts.solutions.length > 0 && <tr>
					<th scope="row">{t("solution.list")}</th>
					<td><ItemSeries items={facts.solutions} tags /></td>
				</tr>}
				{facts.neededBy.length > 0 && (
					<tr>
						<th scope="row">{t("facts.needed_by")}</th>
						<td>
							<ItemSeries items={facts.neededBy} />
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
				{facts.communities.length > 0 && (
					<tr>
						<th scope="row">{t(facts.communities.length === 1 ? "facts.community" : "nav.communities")}</th>
						<td>
							{facts.communities.map((space, index) => (
								<span key={space.id}>
									{index > 0 && ", "}
									<a href={space.href}>{space.name}</a>
								</span>
							))}
						</td>
					</tr>
				)}
				{facts.topics.length > 0 && (
					<tr>
						<th scope="row">{t(facts.topics.length === 1 ? "facts.topic" : "facts.topics")}</th>
						<td><TopicLabels topics={facts.topics} /></td>
					</tr>
				)}
				{isWork && ROLES.map(role => {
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
				{isWork && (
					<tr>
						<th scope="row">{t("facts.license")}</th>
						<td>{facts.license ? licenseText(lang, facts.license) : t(item.missing ? "facts.license_open" : "facts.license_unknown")}</td>
					</tr>
				)}
			</tbody>
		</table>
	);
}

export default function ItemPage({ loaderData, actionData }: Route.ComponentProps) {
	const { lang, t } = useTexts();
	const shell = useShell();
	const signedIn = Boolean(shell?.user);
	const {
		item, picture, completeProfile, tabs, text, facts, viewer, assistant, needs, works, sentences, messages, linking, limits, neighbours, issues,
	} = loaderData;
	const failed = (intent: string): ItemActionResult | undefined => actionData?.intent === intent
		? actionData : loaderData.draft?.intent === intent ? { intent, values: loaderData.draft, errors: {} } : undefined;
	const seen = new Set([item.id]);
	// The original links the names it mentions first too. It takes the place of the translation.
	const [before, seenBefore] = [text.original, new Set([item.id])];
	const listBefore = (name: "already" | "todo") => before?.[name] && before[name] !== text[name].lines
		? <Markdown list value={before[name]} names={text.names} seen={seenBefore} /> : null;
	const textLang = text.state === "pending" ? text.lang : undefined;
	const hasFacts = item.missing || item.type === "project" || isResource(item.type) || facts.url || facts.communities.length > 0 || facts.topics.length > 0;
	const isProject = item.type === "project";
	const asksHelp = !viewer?.manage && !item.missing && !isPeople(item.type) && item.type !== "standard";
	const canSpecialise = viewer?.manage && isProject && !(text.already.lines.length && text.todo.lines.length);
	const helpHref = "#reply";
	const canOpen = !item.missing && !isPeople(item.type) && facts.url;
	const canUse = !loaderData.reviews?.mine?.declared && loaderData.reviews?.mine;
	const translation = (text.summary || text.body || text.already.lines || text.todo.lines || item.titleLang) &&
		text.state !== "original" && <div className="page-tools"><TranslationNote text={text} /></div>;
	const openTasks = () => <Translated ofPage from={text.from} original={listBefore("todo")}>
		<Markdown list value={text.todo.lines} names={text.names} lang={text.todo.lang} seen={seen} />
	</Translated>;
	const details = (text.already.lines.length > 0 || (item.missing && text.todo.lines.length > 0)) && <div className="pair">
		{text.already.lines.length > 0 && (
			<section>
				<h2>{t(isProject ? "field.strength" : "item.already")}</h2>
				<Translated ofPage from={text.from} original={listBefore("already")}>
					<Markdown list value={text.already.lines} names={text.names} lang={text.already.lang} seen={seen} />
				</Translated>
			</section>
		)}
		{item.missing && text.todo.lines.length > 0 && (
			<section>
				<h2>{t("item.todo")}</h2>
				{openTasks()}
			</section>
		)}
	</div>;
	const discussion = tabs.messageCount !== null && <Discussion
		solution={loaderData.solution} readOnly={isPeople(item.type)} revision={failed("revise")}
		messages={messages} replyTo={loaderData.replyTo} here={tabs.page} limit={limits.message} failed={failed("reply")}
		reportError={(failed("report") ?? failed("unsay"))?.errors.form}
	/>;
	return (
		<>
			<ItemTabs tabs={tabs} current="page" />
			<ItemHeading item={item} picture={picture} heading={loaderData.heading}
				original={before && before.title !== item.title ? { title: before.title, from: text.from } : null} />
			{facts.proof && <p className="proof">{loaderData.reviews?.users.length || loaderData.reviews?.reviews.length ? <a href="#reviews">{facts.proof}</a> : facts.proof}</p>}
			<Feedback item={item} detail manage={viewer?.manage && !item.missing} />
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
							<a className="button" href={signedIn ? loaderData.contact : pagePath(lang, "signIn", { next: loaderData.contact })}>{t("profile.write")}</a>
						</p>
					)}
					{!text.summary && !text.body && !completeProfile && !picture && <p className="empty">{t("item.no_text")}</p>}
					{(canOpen || canUse) && (
						<div className="open-row" id={canUse ? "use" : undefined}>
							{canOpen && <WebLink className={viewer?.toConfirm.length ? "button" : "button primary"} href={canOpen}>
								{facts.githubOwner && <NetworkIcon site="GitHub" />}
								{t(facts.repository ? "item.open_repository" : `item.open.${item.type as Exclude<ItemType, "person" | "organization">}`)}
							</WebLink>}
							{canUse && <ReviewForm here={tabs.page} mine={canUse} kind={isProject ? "project" : "resource"} limit={limits.message} failed={failed("use")} />}
						</div>
					)}
					{item.missing && item.stage !== "closed" && <AlsoNeeded buildHref={viewer?.openBuild ? tabs.history : undefined} request={item.id} proposal={loaderData.proposal} viewer={viewer} here={tabs.page} helpHref={helpHref} count={facts.neededCount} error={failed("need")?.errors.project} removal={failed("unlink")?.values.place ? failed("unlink")?.errors.form : undefined} />}
					{viewer && viewer.toConfirm.length > 0 && (
						<ConfirmUse item={item} projects={viewer.toConfirm} error={failed("confirm")?.errors.project} />
					)}
					{item.missing && <div className="item-more request-details">{details}{details && translation}{discussion}</div>}
				</div>
				{(hasFacts || loaderData.mentions.length > 0) && <div className="item-side">
					{hasFacts && <Facts item={item} facts={facts} viewer={viewer} />}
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
					{(asksHelp || issues || (!item.missing && text.todo.lines.length > 0) || canSpecialise) && (
						<section>
							<h2 id="contribute">{t("item.contribute")}</h2>
							{!item.missing && text.todo.lines.length > 0 && (
								<>
									{openTasks()}
									{translation}
								</>
							)}
							<p className="row">
								{canSpecialise && <a className="button" href={`${tabs.edit}#already`}>{t("item.add_strength")}</a>}
								{asksHelp && <a className="button" href={helpHref}>{t("item.offer")}</a>}
								{issues && <WebLink className="button" href={issues}>{t("item.issues")}</WebLink>}
							</p>
						</section>
					)}
					{(needs.length > 0 || viewer?.askFor) && (
						<section>
							<h2 id="needs">{t("item.needs")}</h2>
							<ItemList listed entries={needs} empty={t("item.needs_empty")} />
							{viewer?.askFor && (
								<p>
									<a className="button" href={viewer.askFor}>
										{t("item.ask")}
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
					{loaderData.reviews && <Reviews
						data={loaderData.reviews} here={tabs.page} kind={isProject ? "project" : "resource"} limit={limits.message} signedIn={signedIn}
						failed={failed("use")} revision={failed("revise")} error={(failed("domain") ?? failed("withdraw") ?? (loaderData.reviews.mine?.reviewed === false ? undefined : failed("use")))?.errors.form}
					/>}
					{!item.missing && (sentences.length > 0 || signedIn) && <h2 id="links">{t("item.links")}</h2>}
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
					{neighbours.length > 0 && (
						<section>
							<h2 id="neighbours">{t("item.neighbours")}</h2>
							<ul className="relations">
								{neighbours.map(({ ref, summary, summaryLang }) => (
									<li key={ref.id}>
										<ItemLink item={ref} tags />
										<div className="meta" lang={summaryLang ?? undefined}><Markdown value={summary} /></div>
									</li>
								))}
							</ul>
						</section>
					)}
				</div>
			</div>
		</>
	);
}
