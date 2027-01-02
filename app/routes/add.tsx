import { resolveTags } from "~/lib/wikidata.server";
import { joinTags, tagField } from "~/lib/http/tags";
import { data, redirect } from "react-router";
import { z } from "zod";
import { AddCheck } from "~/components/add-check";
import { AddForm } from "~/components/add-form";
import { nameFromPhrase, toSentence } from "~/lib/domain/text";
import { isResource } from "~/lib/domain/types";
import { findSpace, isCommunity } from "~/lib/domain/spaces";
import { completeUrl, parseHttpsUrl, parsePastedUrl } from "~/lib/domain/urls";
import {
	address, attempt, checkRate, type FormErrors, joinBoxes, joinPickedSpaces, line, paragraphs, parseForm, readIllustratedForm, resourceType, resourceTypes, spaceNames, typedValues, languageChoice, textLanguage, writingLang,
} from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { bothLangs, itemPath, pagePath, translatedPath } from "~/lib/i18n/paths";
import { prefill } from "~/lib/importer/prefill.server";
import type { ImportedPage } from "~/lib/importer/types";
import { resizeImage, selectedImage } from "~/lib/photos/resize";
import type { NewItem, Repository } from "~/lib/repository/types";
import { getServices, type Services } from "~/lib/services.server";
import {
	type AdditionResult, type AddKind, checkNames, findLookAlikes, parseKind,
} from "~/lib/views/addition";
import { pageInfo } from "~/lib/views/page";
import { isSuggested, writingMessage } from "~/lib/views/plain-text";
import { requestsToGather } from "~/lib/views/build";
import { itemRef } from "~/lib/views/present";
import type { Route } from "./+types/add";

const importFields = ["title", "summary", "license", "type"] as const;

function importState(pasted: string, page: ImportedPage | null): "example" | "read" | "unknown" | null {
	if (!pasted) return null;
	if (!page || !page.summary) return "unknown";
	return page.isExample ? "example" : "read";
}

/** A group build starts with what it is for: a dozen requests to tick is enough, the page adds the others. */
const GATHERED = 12;
const IDS = /^[\w-]{1,100}$/;

/** What a page is prepared for: a request to answer or to need, or a group build to complete. */
async function purposeOf(repository: Repository, { forRequest = "", forBuild = "" }: Record<string, string | undefined>) {
	const needs = forRequest.startsWith("needs:");
	const id = forBuild || (needs ? forRequest.slice(6) : forRequest);
	const item = IDS.test(id) ? (await repository.getItems([id])).get(id) : undefined;
	if (!item || item.outcome || !(forBuild ? item.type === "build" : item.isMissing)) return null;
	return { kind: forBuild ? "section" as const : needs ? "need" as const : "solution" as const, item };
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const services = getServices(context);
	const { repository, ownRepositories, user, limits, session, origin, images } = services;
	const url = new URL(request.url);

	const read = (name: string, max: number) => (url.searchParams.get(name) ?? "").trim().slice(0, max);
	/** Kept whole when too long: the form then says so, and nothing is cut in silence. */
	const written = (name: string) => read(name, 1000).toWellFormed();
	const pasted = read("address", limits.url);
	const community = read("community", 40) || read("space", 40);
	const requestedLanguage = writingLang.safeParse(url.searchParams.get("lang")).data;
	const asked = parseKind(url.searchParams.get("kind"));
	// A plain return to the form also finds a draft left at sign-in.
	const previous = session.pageDraftId(asked ?? "project");
	if (previous && request.method === "GET" && [...url.searchParams.keys()].every(key => key === "kind")) {
		throw redirect(pagePath(lang, "add", { kind: asked ?? "project", draft: previous }));
	}
	const saved = session.draft(url.searchParams.get("draft"));
	const draft = saved && saved.kind === asked ? saved : null;
	const takesRepository = asked === null || asked === "project" || asked === "resource";
	const [own, known, spaces, maintained] = await Promise.all([
		user && takesRepository && !draft ? ownRepositories.list(!pasted && request.method === "GET") : [],
		pasted ? repository.searchItems(pasted) : [],
		repository.spaces(),
		user && asked === "missing" ? repository.maintainedItems() : [],
	]);
	const imported = pasted && takesRepository && !draft ? await prefill(services, pasted, own) : null;
	const forBuild = asked === "missing" ? draft?.forBuild ?? read("forBuild", 100) : "";
	const forRequest = takesRepository ? draft?.forRequest ?? read("forRequest", 100) : "";
	const picked = read("section", 100);
	const [purpose, gathered] = await Promise.all([
		purposeOf(repository, { forRequest, forBuild }),
		asked === "build" ? requestsToGather(repository, user, spaces.filter((one) => one.names[lang] === community).map((one) => one.id)) : [],
	]);
	const first = gathered.find((one) => one.id === picked);
	// A page that comes from another one starts in the same communities.
	const near = purpose?.item ?? first ?? maintained.find((one) => one.id === read("project", 60));
	const nearby = near ? spaces.filter((one) => near.spaces.includes(one.id)).map((one) => one.names[lang]).join(", ") : "";
	const guessed: AddKind = imported && isResource(imported.type) ? "resource" : "project";
	const kind = asked ?? guessed;
	return {
		page: pageInfo(lang, {
			title: t(lang, `add.link.${kind}`), description: t(lang, `add.intro.${kind}`),
			alternates: bothLangs((other) => translatedPath(url.pathname + url.search, other)), noindex: true,
		}),
		kind,
		hasDraft: Boolean(draft),
		canIllustrate: Boolean(images && repository.images && (kind === "project" || kind === "resource")),
		expired: url.searchParams.has("draft") && !draft,
		space: community,
		// Someone else, or an assistant, prepared this address: what it says has to be read again.
		suggested: !imported && !draft && ["summary", "url", "license", "communities"].some((name) => url.searchParams.has(name)),
		// Only a community of the site is named in a message that people hand to their assistant.
		writing: isSuggested(kind)
			? writingMessage(lang, kind, origin, limits, (community && findSpace(spaces, community)?.names[lang]) || "")
			: null,
		imported: importState(pasted, imported),
		known: known.map((item) => itemRef(lang, item)),
		purpose: purpose && { kind: purpose.kind, ref: itemRef(lang, purpose.item) },
		requests: [...new Set([...(first ? [first] : []), ...gathered])].slice(0, GATHERED).map((one) => itemRef(lang, one)),
		prefilled: draft ?? {
			forBuild, sections: first?.id ?? "", goal: "", offers: "",
			topics: imported?.topics?.join(",") ?? "",
			forRequest,
			importedFields: imported ? importFields.filter(key => imported[key] && (key !== "type" || isResource(imported.type))).join(",") : "",
			title: imported?.title.slice(0, limits.title).toWellFormed() ?? written("title"),
			summary: imported?.summary.slice(0, limits.summary).toWellFormed() ?? written("summary"),
			url: parsePastedUrl(pasted) ?? imported?.url ?? parseHttpsUrl(completeUrl(written("url"))) ?? "",
			license: imported?.license ?? written("license"),
			type: imported && isResource(imported.type) ? imported.type : resourceType.safeParse(url.searchParams.get("type")).data ?? "",
			spaces: written("communities") || community || nearby,
			lang: requestedLanguage && requestedLanguage !== lang ? requestedLanguage : "auto",
			...(url.searchParams.has("project") ? { project: read("project", 60) } : {}),
		} as Record<string, string>,
		spaceIds: Object.fromEntries(spaces.map(one => [one.names[lang], one.id])),
		spaces: spaces.filter((one) => isCommunity(one) || one.names[lang] === community).toSorted((a, b) => Number(b.names[lang] === community) - Number(a.names[lang] === community))
			.slice(0, 12).map((one) => one.names[lang]),
		projects: maintained.filter((one) => one.type === "project" && !one.isMissing).map((one) => itemRef(lang, one)),
		repositories: own.map((one) => ({ name: one.name, url: one.url })),
		limits,
	};
}

/** The fields, by kind of addition. */
function schemaFor(kind: AddKind, limits: Services["limits"]) {
	const needsAddress = kind === "resource" || kind === "standard";
	const hasType = kind === "resource" || kind === "missing";
	return z.object({
		title: line(limits.title, "error.title.required"),
		summary: paragraphs(limits.summary, "error.summary.required"),
		body: paragraphs(limits.body), already: paragraphs(limits.listField), todo: paragraphs(limits.listField),
		url: address(limits, needsAddress ? "error.url" : undefined),
		license: line(limits.license),
		type: hasType ? resourceType : z.string().transform(() => null),
		goal: line(limits.goal, kind === "build" ? "error.goal" : undefined), offers: resourceTypes,
		lang: languageChoice,
		spaces: spaceNames, tags: tagField(kind === "project" || kind === "resource"),
		project: z.string(),
		maintain: z.string(),
	});
}

export async function action({ request, context }: Route.ActionArgs) {
	const lang = requestLang(request);
	const services = getServices(context);
	const { repository, limits, session, user } = services;
	const form = await readIllustratedForm(request, services);
	const image = selectedImage(form);
	joinPickedSpaces(form);
	joinTags(form);
	joinBoxes(form, "offers");
	joinBoxes(form, "section", "sections");
	const kind = parseKind(form.get("kind")) ?? "project";
	const draftId = new URL(request.url).searchParams.get("draft");
	const draft = session.draft(draftId);
	// A guest sends only an opaque browser reference, never a file.
	const imageKey = z.uuid().safeParse(form.get("imageKey")).data;
	if (!imageKey || (user && !image && imageKey !== draft?.imageKey)) form.delete("imageKey");

	const answer = (step: AdditionResult["step"], errors: FormErrors, check: AdditionResult["check"] = null) =>
		data<AdditionResult>(
			{ step, kind, errors, check, values: typedValues(form), reselect: Boolean(image) },
			{ status: Object.keys(errors).length > 0 ? 400 : 200 },
		);

	const intent = form.get("intent");
	if (draftId && (!draft || draft.kind !== kind)) return answer("form", { form: { key: "add.expired" } });
	if (intent === "discard") {
		if (draft) session.clearDraft();
		session.finishWriting(kind);
		return redirect(pagePath(lang, "add", { kind }), 303);
	}
	if (intent === "prefill" && (kind === "project" || kind === "resource")) {
		const own = user ? await services.ownRepositories.list(false) : [];
		const found = await prefill(services, String(form.get("url") ?? ""), own);
		if (!found) return answer("form", { url: { key: "add.import.unknown" } });
		const filled = [];
		for (const key of importFields) {
			if (!form.get(key) && found[key] && (key !== "type" || isResource(found.type))) {
				form.set(key, found[key]);
				filled.push(key);
			}
		}
		form.set("importedFields", filled.join(","));
		return answer("form", {});
	}
	if (intent === "back") return answer("form", {});
	const parsed = parseForm(schemaFor(kind, limits), form);
	if (parsed.errors) return answer("form", parsed.errors);
	const value = {
		...parsed.value,
		lang: textLanguage(parsed.value.lang, parsed.value.summary)
			?? textLanguage(parsed.value.lang, parsed.value.title)
			?? writingLang.safeParse(draft?.fallback).data ?? lang,
	};
	const tagDetails = await resolveTags(value.tags);
	if (!tagDetails) return answer("form", { tags: { key: "error.tags.unknown" } });
	form.set("tagData", JSON.stringify(tagDetails));
	const details: Record<string, string> = kind === "missing" ? { body: value.body, already: value.already, todo: value.todo, goal: value.goal }
		: kind === "build" ? { goal: value.goal } : {};
	const title = kind === "missing" ? nameFromPhrase(value.title, value.lang) : value.title;
	const unreadable = checkNames({ title });
	if (Object.keys(unreadable).length > 0) return answer("form", unreadable);

	const forRequest = kind === "project" || kind === "resource" ? String(form.get("forRequest") ?? "") : "";
	const forBuild = kind === "missing" ? String(form.get("forBuild") ?? "") : "";
	const purpose = await purposeOf(repository, { forRequest, forBuild });
	const target = purpose && !(purpose.kind === "need" && kind !== "project") ? purpose.item : null;
	const sections = kind === "build" ? String(form.get("sections") ?? "").split(",").filter((id) => IDS.test(id)).slice(0, GATHERED) : [];

	// A guest may prepare a page, never publish or link anything. Only store
	// known, bounded fields. After sign-in the owner reviews the entire form.
	if (!user) {
		const auto = String(form.get("importedFields") ?? "").split(",");
		const savedId = await session.saveDraft({
			...(target ? { forRequest, forBuild } : {}), sections: sections.join(","), offers: value.offers.join(","),
			importedFields: importFields.filter(key => auto.includes(key)).join(","),
			kind, ...details, title: value.title, summary: value.summary, lang: parsed.value.lang, fallback: value.lang,
			url: value.url ?? "", type: value.type ?? "", license: value.license,
			spaces: value.spaces.join(", "), tags: value.tags.join(","),
			tagData: JSON.stringify(tagDetails.map(({ id, name }) => ({ id, name, fr: name }))), maintain: value.maintain === "yes" ? "yes" : "",
			project: "",
			...(imageKey && (kind === "project" || kind === "resource") ? { imageKey } : {}),
		});
		if (!savedId) return answer("form", { form: { key: "error.draft" } });
		const next = pagePath(lang, "add", { kind, draft: savedId });
		return redirect(pagePath(lang, "signIn", { next }), 303);
	}

	const alikes = await findLookAlikes(repository, lang, { kind, title, url: value.url });
	const check = { ...alikes, title, summary: value.summary };
	const looksAlike = alikes.candidates.length > 0 || alikes.projects.length > 0;
	if (intent !== "publish" && looksAlike) return answer("check", {}, check);

	// Joining what exists is only skipped by saying "it is something else".
	const isChoosing = alikes.candidates.length > 0;
	const choice = isChoosing ? form.get("choice") : "new";
	const joined = alikes.candidates.find((entry) => entry.ref.id === choice)?.ref;
	if (choice !== "new" && !joined) return answer("check", { choice: { key: "error.choice" } }, check);


	if (joined) {
		if (kind === "missing" && value.project) {
			const result = await attempt(async () => {
				await checkRate(services, "link");
				const verb = joined.missing ? "needs" : "uses";
				await repository.addLink({ from: value.project, verb, to: joined.id, origin: "declared" });
			});
			// Already linked: the page someone was looking for is there, which is good news.
			if (result.error && result.error.key !== "error.link.duplicate") return answer("check", { form: result.error }, check);
		}
		if (draft) session.clearDraft();
		session.finishWriting(kind);
		session.setFlash(kind === "missing" && value.project ? "joined" : "existing");
		return redirect(joined.href, 303);
	}

	const editor = services.images;
	if (image && (!editor || !repository.images || (kind !== "project" && kind !== "resource"))) {
		return answer("form", { image: { key: "error.photo" } });
	}
	const item: NewItem = {
		lang: value.lang, spaces: value.spaces, tags: value.tags, tagDetails, title, ...details, summary: toSentence(value.summary, limits.summary), isMissing: kind === "missing",
		...(kind === "project" && value.offers.length > 0 && { offers: value.offers }),
		type: kind === "project" || kind === "standard" || kind === "build" ? kind : (value.type ?? "code"),
		url: kind === "missing" || kind === "build" ? null : value.url,
		license: kind === "missing" || kind === "standard" || kind === "build" ? null : value.license || null,
	};
	const result = await attempt(async () => {
		await checkRate(services, "publish");
		return repository.publish({
			item,
			maintain: kind === "project" || (kind === "resource" && value.maintain === "yes"),
			...(kind === "missing" && value.project ? { forProject: value.project } : {}),
			...(target && purpose?.kind === "need" && { need: { existing: target.id } }),
			...(target && purpose?.kind === "solution" && { forRequest: target.id }),
			...(target && purpose?.kind === "section" && { forBuild: target.id }),
			...(sections.length > 0 && { sections }),
		}, image && editor ? await resizeImage(editor, image) : undefined);
	});
	if (result.error) return answer(looksAlike ? "check" : "form", { form: result.error }, check);
	if (draft) session.clearDraft();
	session.finishWriting(kind);
	if (target && purpose) {
		const { kind: reason } = purpose;
		session.setFlash(reason === "need" ? "needed" : reason === "solution" ? "solution_added" : "section_added");
		const place = reason === "need" ? "" : reason === "solution" ? "#solutions" : `#section-${result.value.id}`;
		return redirect(itemPath(lang, target.slugs[lang]) + place, 303);
	}
	session.setFlash(kind === "build" ? "build_opened" : "published");
	return redirect(itemPath(lang, result.value.slugs[lang]), 303);
}

export default function Add({ loaderData, actionData }: Route.ComponentProps) {
	const { limits, spaces, projects } = loaderData;
	if (actionData?.step === "check" && actionData.check) {
		return <AddCheck canIllustrate={loaderData.canIllustrate} result={actionData} check={actionData.check} />;
	}
	return (
		<AddForm
			kind={actionData?.kind ?? loaderData.kind} values={actionData?.values ?? loaderData.prefilled}
			errors={actionData?.errors ?? {}} canIllustrate={loaderData.canIllustrate} reselect={actionData?.reselect}
			hasDraft={loaderData.hasDraft} expired={loaderData.expired} fromAction={Boolean(actionData)}
			space={loaderData.space} imported={actionData ? null : loaderData.imported}
			known={actionData ? [] : loaderData.known}
			spaces={spaces} spaceIds={loaderData.spaceIds} projects={projects} requests={loaderData.requests} purpose={loaderData.purpose} repositories={loaderData.repositories} limits={limits}
			suggested={!actionData && loaderData.suggested} writing={loaderData.writing}
		/>
	);
}
