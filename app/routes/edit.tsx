import { resolveTags } from "~/lib/wikidata.server";
import { joinTags, tagField } from "~/lib/http/tags";
import { TagField } from "~/components/tag-field";
import { data, redirect } from "react-router";
import { z } from "zod";
import { CommunityField, ErrorText, Field, OffersField, RequestFields } from "~/components/forms";
import { LinkForm } from "~/components/link-form";
import { ImageField } from "~/components/item-image";
import { ItemTabs } from "~/components/item-tabs";
import { PhotoForm, ProfileForm } from "~/components/profile-form";
import { CsrfField, fromLanguage, useTexts, WebLink } from "~/components/shell";
import { DRAWINGS, drawingLabel, drawingPath, drawingSeries, photoPath, picturePath } from "~/lib/domain/drawings";
import { changedFields, mark, marks, mayEdit, withCurrent } from "~/lib/domain/edits";
import { DomainError } from "~/lib/domain/errors";
import { isCommunity } from "~/lib/domain/spaces";
import { differingLicense } from "~/lib/domain/licenses";
import { guessLang, slugify } from "~/lib/domain/text";
import { acceptsImage, isPeople, isUsable, RESOURCE_TYPES, type ItemCard, type ItemFields } from "~/lib/domain/types";
import {
	address, attempt, checkRate, type FormErrors, joinBoxes, joinPickedSpaces, line, paragraphs, parseForm, readIllustratedForm, resourceTypes, spaceNames, typedValues,
} from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { languageName, t } from "~/lib/i18n/messages";
import { itemPath, pagePath } from "~/lib/i18n/paths";
import { resizeImage, resizePhoto, selectedImage } from "~/lib/photos/resize";
import { getServices } from "~/lib/services.server";
import { checkNames } from "~/lib/views/addition";
import { discussionCount, itemAlternates, itemCrumbs, itemTabs, requireItem } from "~/lib/views/item-page";
import { removableLinks } from "~/lib/views/links-view";
import { pageInfo } from "~/lib/views/page";
import { fieldKey, itemRef, localize } from "~/lib/views/present";
import type { Route } from "./+types/edit";

/** The same communities, whatever the order they were typed in. */
const slugs = (names: string[]) => names.map(slugify).filter(Boolean).toSorted().join();

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { auth, repository, session, user, limits, images, config } = getServices(context);
	const item = await requireItem(repository, lang, params.slug, "edit");
	const here = itemPath(lang, item.slugs[lang], "edit");
	if (!user) throw redirect(pagePath(lang, "signIn", { next: here }));
	const isMe = item.id === user.itemId;
	const canIllustrate = Boolean(images && repository.images && acceptsImage(item));
	const [messageCount, maintained, links, taken, imageVersion, accounts] = await Promise.all([
		discussionCount(repository, item), repository.maintainedItems(), repository.linksOf([item.id]),
		isMe ? repository.takenDrawings() : new Set<number>(),
		canIllustrate ? repository.images?.version(item.id) : null,
		isMe ? auth.linkedAccounts?.(user.id).catch(() => null) : null,
	]);
	if (!mayEdit(item, links, user)) {
		session.setFlash("not_yours");
		throw redirect(`${itemPath(lang, item.slugs[lang])}#discussion`);
	}
	const isOpen = !isPeople(item.type) && !item.managed;
	const { fields, state, from, lang: textLang } = localize(lang, item.text);
	const title = isMe ? t(lang, "profile.title") : t(lang, "edit.title", { title: itemRef(lang, item).title });
	// Only the people who look after an item change its address.
	const looksAfter = !!item.canManage || maintained.some((one) => one.id === item.id);
	const about = looksAfter && !item.isMissing && item.type !== "build"
		? { url: item.url ?? "", license: item.license ?? "", ...(isUsable(item) && { type: item.type }), ...(item.type === "project" && { offers: (item.offers ?? []).toSorted().join() }) }
		: null;
	const tags = (item.tags ?? []).toSorted().join();
	const spaces = !isMe && ((isOpen && item.createdBy === user.id) || looksAfter)
		? {
				typed: (await repository.spaces(item.spaces)).map((one) => one.names[lang]).join(", "),
				known: (await repository.spaces()).filter((one) => isCommunity(one) || item.spaces.includes(one.id)).slice(0, 8).map((one) => one.names[lang]),
			}
		: null;
	return {
		ref: itemRef(lang, item),
		mine: isMe || item.isMissing || item.type === "build" ? [] : removableLinks(lang, item, links,
			await repository.getItems(links.flatMap((link) => [link.from, link.to])), user, maintained),
		page: pageInfo(lang, {
			title, description: title, alternates: itemAlternates(item, "edit"),
			crumbs: itemCrumbs(lang, item, "tabs.edit"), noindex: true,
		}),
		tabs: itemTabs(lang, item, messageCount, links, user),
		fields, state, from, textLang, canIllustrate,
		image: imageVersion ? { id: item.id, version: imageVersion, title: fields.title } : null,
		// One's own page is a form of its own, with a picture.
		profile: isMe
			? {
					contacts: (accounts ?? []).flatMap(({ provider, handle }) =>
						handle ? [`https://${provider === "github" ? "github.com" : "x.com"}/${handle}`] : []),
					id: user.id, current: picturePath(user), start: user.drawing ?? user.ownDrawing, taken,
					account: config.mode === "supabase" ? pagePath(lang, "signIn", { next: here }) : null,
					hasPhoto: user.hasPhoto, photoVersion: user.photoVersion, canSend: images !== null,
					values: {
						name: fields.title, summary: fields.summary, body: fields.body, url: item.url ?? "",
						picture: user.drawing === null && user.hasPhoto ? "photo" : String(user.drawing ?? user.ownDrawing),
					},
				}
			: null,
		missing: item.isMissing, type: item.type, isBuild: item.type === "build",
		address: about,
		// What GitHub says of the licence, to compare with the one typed.
		github: about && item.url && item.github?.license ? { url: item.url, license: item.github.license } : null,
		spaces,
		tagData: JSON.stringify(item.tagDetails ?? []),
		tags: spaces && isUsable(item) ? tags : null,
		shown: marks({ tags, ...fields, ...about, ...(spaces ? { spaces: slugs(spaces.typed.split(",")) } : {}) }),
		limits,
	};
}

const isDrawing = (value: string) => /^\d{1,4}$/.test(value) && Number(value) < DRAWINGS;

export async function action({ request, params, context }: Route.ActionArgs) {
	const lang = requestLang(request);
	const services = getServices(context);
	const { repository, limits, session, user, images } = services;
	const form = await readIllustratedForm(request, services);
	const item = await requireItem(repository, lang, params.slug, "edit", 307);
	const here = itemPath(lang, item.slugs[lang], "edit");
	if (!user) throw redirect(pagePath(lang, "signIn", { next: here }), 303);
	const image = selectedImage(form);
	const saved: Record<string, string> = {};
	const refuse = (errors: FormErrors) =>
		data({
			intent: String(form.get("intent")), errors, values: typedValues(form), reselect: Boolean(image && !("image" in saved)),
		}, { status: 400 });

	if (item.id === user.itemId) {
		if (!form.has("picture") && form.has("kept")) form.set("picture", String(form.get("kept")));
		if (form.get("intent") === "drawings") return data({ intent: "drawings", reselect: false, errors: {} as FormErrors, values: typedValues(form) });
		if (form.get("intent") === "photo") {
			const file = form.get("photo");
			const result = await attempt(async () => {
				await checkRate(services, "edit");
				if (form.get("remove") === "yes") return repository.setPhoto(null);
				if (!images || !(file instanceof File) || file.size === 0) throw new DomainError("error.photo.none");
				await repository.setPhoto(await resizePhoto(images, file));
			});
			if (result.error) return refuse({ photo: result.error });
			session.setFlash("edited");
			return redirect(here, 303);
		}
		const parsed = parseForm(
			z.object({
				name: line(limits.title, "error.title.required"), summary: line(limits.summary),
				body: paragraphs(limits.body), url: address(limits), picture: z.string(),
			}),
			form,
		);
		if (parsed.errors) return refuse(parsed.errors);
		const { picture, ...profile } = parsed.value;
		const drawing = isDrawing(picture) ? Number(picture) : null;
		if (drawing === null && !(picture === "photo" && user.hasPhoto)) return refuse({ picture: { key: "error.choice" } });
		const unreadable = checkNames({ name: profile.name });
		if (Object.keys(unreadable).length > 0) return refuse(unreadable);
		const result = await attempt(async () => {
			await checkRate(services, "edit");
			const current = user.drawing ?? (user.hasPhoto ? null : user.ownDrawing);
			if (drawing !== null && drawing !== current && (await repository.takenDrawings()).has(drawing)) {
				throw new DomainError("error.drawing.taken");
			}
			// A profile starts empty, independently of the language of the account.
			const first = !item.text.original.summary && !item.text.original.body;
			const source = first ? guessLang(`${profile.summary} ${profile.body}`) : null;
			return repository.saveProfile(source ?? lang, { ...profile, drawing });
		});
		if (result.error?.key === "error.name.given") return refuse({ name: result.error });
		if (result.error) return refuse({ [result.error.key === "error.drawing.taken" ? "picture" : "form"]: result.error });
		session.setFlash("edited");
		return redirect(itemPath(lang, result.value.slugs[lang]), 303);
	}

	const choosesSpaces = form.has("spaces");
	joinPickedSpaces(form);
	joinTags(form);
	joinBoxes(form, "offers");
	const parsed = parseForm(
		z.object({
			title: line(limits.title, "error.title.required"),
			summary: paragraphs(limits.summary, "error.summary.required"),
			body: paragraphs(limits.body), already: paragraphs(limits.listField), todo: paragraphs(limits.listField), goal: line(limits.goal, item.type === "build" ? "error.goal" : undefined), offers: resourceTypes,
			spaces: spaceNames, tags: tagField(isUsable(item)), url: address(limits), license: line(limits.license),
		}),
		form,
	);
	if (parsed.errors) return refuse(parsed.errors);
	const { spaces, tags, offers: ticked, ...typed } = parsed.value;

	// One button saves the page, and only what this person changed: what they left as it was
	// shown may have been translated or edited by someone else since.
	const shown = String(form.get("shown") ?? "").split(" ");
	const touched = (name: string, text = String(form.get(name) ?? "")) => !shown.includes(`${name}:${mark(text)}`);
	const names = ["title", "summary", "body", "already", "todo", "goal"] as const;
	const fields: Partial<ItemFields> = Object.fromEntries(names.filter((name) => form.has(name) && touched(name)).map((name) => [name, typed[name]]));
	const url = touched("url") ? typed.url : item.url;
	const license = touched("license") ? typed.license || null : item.license;
	const selected = form.has("type") && touched("type") ? form.get("type") : undefined;
	const choice = z.enum(["project", ...RESOURCE_TYPES]).optional().safeParse(selected);
	if (!choice.success || (selected && !isUsable(item))) return refuse({ type: { key: "error.type" } });
	const type = choice.data === item.type ? undefined : choice.data;
	if (type && type !== "project") {
		if (!url) return refuse({ url: { key: "error.edit.resource_url" } });
		if ((await repository.linksOf([item.id])).some(link => link.from === item.id && link.verb === "needs")) {
			return refuse({ type: { key: "error.edit.needs" } });
		}
	}

	// The text goes last, since a new name may change the address of the page.
	const changes: { save: () => Promise<ItemCard | void>; shown: Record<string, string> }[] = [];
	const removing = form.get("removeImage") === "yes";
	if (image || removing) {
		const store = repository.images;
		if (!store || !images || !acceptsImage(item) || !mayEdit(item, await repository.linksOf([item.id]), user)) {
			return refuse({ image: { key: "error.edit.not_yours" } });
		}
		if (image && removing) return refuse({ image: { key: "error.image.choice" } });
		const previous = String(form.get("imageVersion") ?? "") || null;
		if (previous && !z.uuid().safeParse(previous).success) return refuse({ image: { key: "error.image.changed" } });
		changes.push({
			save: async () => store.save(item.id, previous, image ? await resizeImage(images, image) : null),
			shown: { image: "" },
		});
	}
	const ids = tags.toSorted().join();
	if (form.has("tags") && touched("tags", ids) && ids !== (item.tags ?? []).toSorted().join()) {
		const details = await resolveTags(tags, item.tagDetails);
		if (!details) return refuse({ tags: { key: "error.tags.unknown" } });
		changes.push({ save: () => repository.setTags(item.id, tags, details), shown: { tags: ids } });
	}
	if (choosesSpaces && touched("spaces", slugs(spaces)) && slugs(spaces) !== slugs((await repository.spaces(item.spaces)).map((one) => one.names[lang]))) {
		changes.push({ save: () => repository.setSpaces(item.id, spaces, lang), shown: { spaces: slugs(spaces) } });
	}
	const offers = form.has("asksOffers") && (type ?? item.type) === "project" && touched("offers", ticked.toSorted().join()) ? ticked : undefined;
	if (type || offers || (form.has("url") && (url !== item.url || license !== item.license))) {
		changes.push({
			save: () => repository.editAddress(item.id, { url, license, type, offers }),
			shown: { ...(type && { type }), ...(offers && { offers: offers.toSorted().join() }), url: String(form.get("url") ?? ""), license: String(form.get("license") ?? "") },
		});
	}
	if (Object.keys(fields).length > 0) {
		const text = await attempt(async () => changedFields(item, lang, withCurrent(item, lang, fields)));
		if (!text.error) changes.push({ save: () => repository.editText(item.id, lang, fields), shown: {} });
		else if (text.error.key !== "error.edit.nothing") return refuse({ title: text.error });
	}
	if (changes.length === 0) return refuse({ form: { key: "error.edit.nothing" } });

	const result = await attempt(async () => {
		await checkRate(services, "edit");
		let page = item;
		for (const change of changes) {
			page = (await change.save()) ?? page;
			Object.assign(saved, change.shown);
		}
		return page.slugs[lang];
	});
	if (result.error && Object.keys(saved).length > 0) {
		// What was saved counts as shown: the form comes back with the same words.
		form.set("shown", [...shown.filter((one) => !Object.keys(saved).includes(one.split(":")[0] ?? "")), marks(saved)].join(" "));
		return refuse({ form: result.error, rest: { key: "edit.partly" } });
	}
	if (result.error) return refuse({ form: result.error });
	session.setFlash("edited");
	return redirect(itemPath(lang, result.value), 303);
}

export default function Edit({ loaderData, actionData }: Route.ComponentProps) {
	const { lang, t } = useTexts();
	const { page, tabs, fields, state, from, textLang, profile, missing, address: current, github: source, spaces, shown, limits } = loaderData;
	const failed = actionData?.intent === "text" ? actionData : undefined;
	const isProject = loaderData.type === "project";
	const goal = loaderData.isBuild && <Field id="goal" name="goal" label={t("field.goal")} rows={2} maxLength={limits.goal} required
		lang={textLang === lang ? undefined : textLang} error={failed?.errors.goal} defaultValue={failed?.values.goal ?? fields.goal} />;
	const field = (name: keyof ItemFields, max: number, rows?: number) => (
		<Field
			id={name} name={name} label={t(fieldKey(loaderData, name))} rows={rows} maxLength={max}
			required={name === "title" || name === "summary"} lang={textLang === lang ? undefined : textLang}
			error={failed?.errors[name]} defaultValue={failed?.values[name] ?? fields[name]}
		/>
	);
	const note = { from: fromLanguage(lang, from), lang: languageName(lang, lang) };
	// The page keeps its own licence. GitHub's is only pointed at when the two clearly differ.
	const licenseHint = (typed: string) => {
		// After a refused save with a new address, GitHub's licence is the old repository's.
		const sameAddress = (failed?.values.url ?? current?.url) === current?.url;
		const github = source && sameAddress && differingLicense(typed, source.license);
		if (!github || !source) return undefined;
		const [before, after = ""] = t("edit.license_github", { license: github }).split("{link}");
		return <>{before}<WebLink href={source.url}>{t("edit.license_repository")}</WebLink>{after}</>;
	};
	if (profile) {
		// The form of the photo holds none of the words.
		const typed = actionData?.intent === "photo" ? undefined : actionData;
		const values = { ...profile.values, ...typed?.values };
		const asked = Number(typed?.values.series ?? 0) + (typed?.intent === "drawings" ? 1 : 0);
		const { drawings, series, more } = drawingSeries(profile.start, asked, profile.taken);
		const picture = (number: number) => ({ value: String(number), src: drawingPath(number), alt: drawingLabel(number, lang) });
		const choice = Number(values.picture);
		const lost = values.picture !== profile.values.picture && profile.taken.has(choice);
		if (lost || typed?.errors.picture) values.picture = profile.values.picture;
		const kept = isDrawing(values.picture) && !drawings.includes(Number(values.picture)) ? picture(Number(values.picture)) : null;
		return (
			<>
				<ItemTabs tabs={tabs} current="edit" />
				<h1>{page.title}</h1>
				<div className="identity profile-current">
					<img src={profile.current} width="96" height="96" alt="" />
					<div>
						<b>{profile.values.name}</b>
						{profile.account && <div><a href={`${profile.account}#accounts`}>{t("profile.accounts")}</a></div>}
					</div>
				</div>
				{profile.canSend && <PhotoForm hasOwn={profile.photoVersion !== null} error={actionData?.errors.photo} />}
				<ProfileForm
					values={values} contacts={profile.contacts} errors={typed?.errors ?? {}} series={series} limits={limits}
					textLang={textLang === lang ? undefined : textLang}
					pictures={drawings.map(picture)} kept={kept} more={more}
					photo={profile.hasPhoto ? photoPath(profile) : null}
					lost={lost}
				/>
				{profile.account && <p><a href={`${profile.account}#delete-account`}>{t("auth.delete")}</a></p>}
			</>
		);
	}
	return (
		<>
			<ItemTabs tabs={tabs} current="edit" />
			<h1 className="visually-hidden">{page.title}</h1>
			{state === "pending" && <p>{t("edit.to_translate", note)}</p>}
			<form method="post" encType={loaderData.canIllustrate ? "multipart/form-data" : undefined} className={`stack wide editor edit-page${missing ? " wanting" : loaderData.isBuild ? " building" : ""}`}>
				<CsrfField />
				<input type="hidden" name="intent" value="text" />
				<input type="hidden" name="shown" value={failed?.values.shown ?? shown} />
				{failed?.errors.form && (
					// After a refusal, reading starts again on the reason.
					// oxlint-disable-next-line jsx-a11y/no-autofocus
					<div tabIndex={-1} autoFocus role="alert">
						<ErrorText error={failed.errors.form} />
						{failed.errors.rest && <p>{t("edit.partly")}</p>}
					</div>
				)}
				{missing ? (
					<RequestFields values={{ ...fields, ...failed?.values }} errors={failed?.errors ?? {}} limits={limits}
						lang={textLang === lang ? undefined : textLang} />
				) : <>
					{field("title", limits.title, 1)}
					{current?.type && <div className="field">
						<label htmlFor="type">{t("edit.type")}</label>
						<select id="type" name="type" defaultValue={failed?.values.type ?? current.type}
							aria-invalid={failed?.errors.type ? true : undefined} aria-describedby="type-info">
							<option value="project">{t("type.project")}</option>
							<optgroup label={t("nav.resources")}>
								{RESOURCE_TYPES.map(type => <option value={type} key={type}>{t("edit.resource", { type: t(`type.${type}`) })}</option>)}
							</optgroup>
						</select>
						<div id="type-info">
							<ErrorText error={failed?.errors.type} />
							{loaderData.mine.some(link => link.id.startsWith("needs:")) && <a className="hint" href="#links">{t("edit.needs")}</a>}
						</div>
					</div>}
					{loaderData.canIllustrate && <ImageField current={loaderData.image} error={failed?.errors.image} reselect={failed?.reselect} />}
					{field("summary", limits.summary, 3)}
					{goal}
					{field("body", limits.body, 6)}
					{isProject || fields.already ? field("already", limits.listField, 3) : <input type="hidden" name="already" value="" />}
					{isProject || fields.todo ? field("todo", limits.listField, 4) : <input type="hidden" name="todo" value="" />}
				</>}
				{current && (
					<>
						{isProject && <OffersField value={failed?.values.offers ?? current.offers} />}
						<Field
							id="url" name="url" type="url" label={t(current.type ? "form.address" : "add.project.url")}
							maxLength={limits.url} error={failed?.errors.url} defaultValue={failed?.values.url ?? current.url}
						/>
						<Field
							id="license" name="license" label={t("form.license")} hint={licenseHint(failed?.values.license ?? current.license)}
							maxLength={limits.license} error={failed?.errors.license}
							defaultValue={failed?.values.license ?? current.license}
						/>
					</>
				)}
				{loaderData.tags !== null && <TagField data={failed?.values.tagData ?? loaderData.tagData} value={failed?.values.tags ?? loaderData.tags} error={failed?.errors.tags} />}
				{spaces && (
					<CommunityField
						label={t("add.spaces")} known={spaces.known} value={failed?.values.spaces ?? spaces.typed}
						error={failed?.errors.spaces}
					/>
				)}
				<button className="primary">{t("edit.button")}</button>
			</form>
			{!missing && !loaderData.isBuild && <section className="wide">
				<h2 id="links">{t("item.links")}</h2>
				<LinkForm editing here={loaderData.ref} linking={{ query: "", proposals: [], mine: loaderData.mine }} />
			</section>}
			{tabs.manage && <p className="manage-link"><a href={tabs.manage}>{t("tabs.manage")}</a></p>}
		</>
	);
}
