import { data, redirect } from "react-router";
import { z } from "zod";
import { Verified } from "~/components/items";
import { MessageItem, type MessageView } from "~/components/discussion";
import { ErrorText, Field, LanguageField } from "~/components/forms";
import { CsrfField, useTexts } from "~/components/shell";
import { picturePath } from "~/lib/domain/drawings";
import { attempt, checkRate, type FormErrors, paragraphs, parseForm, readForm, typedValues, languageChoice, textLanguage } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { messagesPath, pagePath } from "~/lib/i18n/paths";
import { getServices } from "~/lib/services.server";
import { pageInfo } from "~/lib/views/page";
import { localize } from "~/lib/views/present";
import type { ItemActionResult } from "./item";
import type { Route } from "./+types/messages";

const PER_PAGE = 40;
const total = (counts: Record<string, number>) => Object.values(counts).reduce((sum, n) => sum + n, 0);

async function participants({ request, context }: Route.LoaderArgs | Route.ActionArgs) {
	const lang = requestLang(request);
	const services = getServices(context);
	services.protectConversation();
	const { user, repository } = services;
	const viewer = request.headers.get("X-Mail-Viewer");
	if (viewer && viewer !== user?.id) throw data(null, { status: 403 });
	const params = new URL(request.url).searchParams;
	const id = params.get("with");
	if (!user) throw redirect(pagePath("signIn", { next: messagesPath(id ?? undefined) }), 303);
	const partner = id ? (await repository.profiles([id])).get(id) : null;
	if (id && (!partner?.itemId || id === user.id)) throw data(null, { status: 404 });
	const offset = Number(params.get("offset"));
	return { lang, user, partner, services, repository, offset: Number.isSafeInteger(offset) && offset > 0 && offset < 1000000 ? offset : 0 };
}

export async function loader(args: Route.LoaderArgs) {
	const { lang, user, partner, repository, services, offset } = await participants(args);
	await repository.experts.receive();
	const title = t(lang, "messages.title");
	const inbox = messagesPath();
	const page = pageInfo(lang, {
		title, description: t(lang, "messages.hint"), noindex: true,
		path: messagesPath(partner?.id, offset),
		crumbs: partner ? [{ label: title, href: inbox }, { label: partner.name }] : undefined,
	});
	if (!partner) {
		const [threads, counts] = await Promise.all([repository.conversations(), repository.unreadBySender()]);
		const profiles = await repository.profiles(threads.map((one) => one.partner));
		const people = await repository.getItems([...profiles.values()].flatMap(p => p.itemId ?? []));
		const conversations = threads.flatMap(({ partner: id, at }) => {
			const person = profiles.get(id);
			return person?.itemId ? [{ verified: !!people.get(person.itemId)?.verified, expert: !!people.get(person.itemId)?.expertise, at, unread: counts[id] ?? 0, href: messagesPath(id), name: person.name, picture: picturePath(person) }] : [];
		});
		return { page, conversations, thread: null, unreadTotal: total(counts) };
	}

	const [rows, people] = await Promise.all([
		repository.privateMessages(partner.id, offset, PER_PAGE + 1),
		repository.getItems([partner, user].flatMap(p => p.itemId ?? [])),
	]);
	const messages = rows.slice(0, PER_PAGE).toReversed().map((message): MessageView => {
		const isMine = user.id === message.by;
		const author = isMine ? user : partner;
		const shown = localize(lang, message.text);
		return {
			id: message.id, at: message.at, edited: message.edited, author: author.name, authorHref: null, verified: !!people.get(author.itemId ?? "")?.verified, expert: !!people.get(author.itemId ?? "")?.expertise,
			picture: picturePath(author), lang: shown.lang, state: shown.state, from: shown.from, provenance: shown.provenance,
			text: shown.fields.text,
			original: shown.original?.text ?? null,
			reported: false, isMine, editableText: isMine ? message.text.original.text : null,
		};
	});
	// Leave older pages, the lookahead row and messages received while reading untouched.
	if (args.request.method === "GET" && !args.request.headers.get("Sec-Purpose")?.includes("prefetch")) {
		const changed = await repository.markMessagesRead(messages.filter((m) => !m.isMine).map((m) => m.id));
		if (changed) services.notify?.(user.id);
	}
	return {
		page, conversations: [], unreadTotal: total(await repository.unreadBySender()), thread: {
			verified: !!people.get(partner.itemId ?? "")?.verified, expert: !!people.get(partner.itemId ?? "")?.expertise, name: partner.name, picture: picturePath(partner), messages, limit: services.limits.message,
			older: rows.length > PER_PAGE ? messagesPath(partner.id, offset + PER_PAGE) : null,
			newer: offset ? messagesPath(partner.id, Math.max(0, offset - PER_PAGE)) : null,
		},
	};
}

export async function action(args: Route.ActionArgs) {
	const { lang, user, partner, services, repository, offset } = await participants(args);
	if (!partner) throw data(null, { status: 400 });
	const form = await readForm(args.request, services);
	const intent = String(form.get("intent"));
	const id = String(form.get("message"));
	const refuse = (errors: FormErrors) =>
		data<ItemActionResult>({ intent, errors, values: typedValues(form) }, { status: 400 });
	const text = paragraphs(services.limits.message, "error.message.empty");
	const result = await attempt(async () => {
		await checkRate(services, "message");
		if (intent === "unsay") {
			await repository.deletePrivate(partner.id, id);
		} else if (intent === "revise") {
			const parsed = parseForm(z.object({ lang: languageChoice, text }), form);
			if (parsed.errors) return parsed.errors;
			await repository.editPrivate(partner.id, id, parsed.value.text, textLanguage(parsed.value.lang, parsed.value.text));
		} else if (intent === "send") {
			const parsed = parseForm(z.object({ lang: languageChoice, text }), form);
			if (parsed.errors) return parsed.errors;
			await repository.sendPrivate(partner.id, textLanguage(parsed.value.lang, parsed.value.text) ?? lang, parsed.value.text);
		} else throw data(null, { status: 400 });
	});
	if (result.error) return refuse({ form: result.error });
	if (result.value) return refuse(result.value);
	services.notify?.(partner.id);
	services.notify?.(user.id);
	return redirect(intent === "revise"
		? `${messagesPath(partner.id, offset)}#message-${encodeURIComponent(id)}`
		: `${messagesPath(partner.id)}#reply`, 303);
}

export default function Messages({ loaderData, actionData }: Route.ComponentProps) {
	const { date, t, lang, plural } = useTexts();
	const { page, conversations, thread } = loaderData;
	const failed = actionData?.intent === "send" ? actionData : undefined;
	if (!thread) return (
		<>
			<h1>{page.title}</h1>
			<div data-inbox="" aria-live="polite">
			{conversations.length ? (
				<ul className="messages inbox">
					{conversations.map((one) => (
						<li className={one.unread ? "message-head unread" : "message-head"} key={one.href}>
							<img src={one.picture} alt="" width="40" height="40" />
							<a href={one.href}>{one.name}</a>{one.verified && <Verified expert={one.expert} />}
							{one.unread > 0 && <strong>{plural("messages.unread", one.unread)}</strong>}
							<time className="meta" dateTime={one.at}>{date(one.at)}</time>
						</li>
					))}
				</ul>
			) : <p className="empty">{t("messages.empty")}</p>}
			</div>
		</>
	);
	return (
		<>
			<h1 className="with-picture"><img src={thread.picture} width="72" height="72" alt="" /><span>{thread.name}{thread.verified && <Verified expert={thread.expert} />}</span></h1>
			<ErrorText error={actionData?.errors.form} />
			<span data-older="">{thread.older && <a href={thread.older}>{t("messages.older")}</a>}</span>
			<ol className="messages private-thread" aria-live="polite" data-latest={thread.newer ? undefined : ""}>
				{thread.messages.map((message) => (
					<MessageItem key={message.id} message={message} canReport={false} limit={thread.limit}
						revision={actionData?.intent === "revise" ? actionData : undefined} />
				))}
			</ol>
			{thread.newer ? <a href={thread.newer}>{t("messages.newer")}</a> : (
				<form method="post" id="reply" className="stack">
					<CsrfField />
					<input type="hidden" name="intent" value="send" />
					<Field id="reply-text" name="text" label={t("messages.label")} rows={4} maxLength={thread.limit}
						required error={failed?.errors.text} defaultValue={failed?.values.text} />
					<details className="more" open={Boolean(failed?.errors.lang || (failed?.values.lang && failed.values.lang !== "auto" && failed.values.lang !== lang))}>
						<summary>{t("form.language")}</summary>
						<LanguageField id="reply-lang" value={failed?.values.lang} />
					</details>
					<button>{t("messages.send")}</button>
				</form>
			)}
		</>
	);
}
