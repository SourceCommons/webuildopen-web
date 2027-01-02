import { ItemSeries, Verified } from "~/components/items";
import { expertise } from "~/lib/domain/experts";
import { NETWORKS } from "~/lib/auth/identities";
import { data, redirect } from "react-router";
import { z } from "zod";
import { ErrorText, Field } from "~/components/forms";
import { CsrfField, Rich, WebLink, useShell, useTexts } from "~/components/shell";
import { SIGN_IN_METHODS } from "~/lib/auth/types";
import { DomainError } from "~/lib/domain/errors";
import { attempt, checkRate, type FormError, line, readForm } from "~/lib/http/forms";
import { requestLang } from "~/lib/http/lang";
import { t } from "~/lib/i18n/messages";
import { CONTACT, HOME, itemPath, messagesPath, pagePath, safeInternalPath } from "~/lib/i18n/paths";
import { parseKind } from "~/lib/views/addition";
import { getServices } from "~/lib/services.server";
import { pageInfo } from "~/lib/views/page";
import { itemRef } from "~/lib/views/present";
import type { Route } from "./+types/sign-in";

export async function loader({ request, context }: Route.LoaderArgs) {
	const lang = requestLang(request);
	const { user, auth, session, repository, protectConversation } = getServices(context);
	protectConversation();
	const tab = new URL(request.url).searchParams.get("tab");
	if ((tab === "admin" || tab === "pro") && user && !user.superadmin) throw data(null, { status: 403 });
	const directory = tab === "admin" && user?.superadmin ? await repository.experts.directory() : null;
	const waitlist = tab === "pro" && user?.superadmin ? await repository.ratings.pro.waitlist() : null;
	const waited = waitlist ? await repository.getItems(waitlist.flatMap(({ page, projects }) => [...(page ? [page] : []), ...projects])) : null;
	const people = directory ? await repository.getItems(directory.flatMap(person => person.page ?? [])) : null;
	const next = safeInternalPath(new URL(request.url).searchParams.get("next"), HOME);
	const destination = new URL(next, request.url);
	const adding = destination.pathname === pagePath("add");
	const privatePage = [pagePath("signIn"), pagePath("news")].includes(destination.pathname);
	const [methods, accounts] = await Promise.all([
		auth.methods(), user && auth.linkedAccounts ? auth.linkedAccounts(user.id).catch(() => null) : null,
	]);
	return {
		page: pageInfo(lang, {
			title: t(lang, user ? "auth.account" : "sign_in.title"), description: t(lang, "sign_in.intro"),
			path: pagePath("signIn", { next }),
			noindex: true, crumbs: [],
		}),
		next, admin: !!user?.superadmin, connections: tab === "connections",
		workEmail: destination.pathname.endsWith("/experts/write") ? session.draft(destination.searchParams.get("draft"))?.email : undefined,
		directory: directory?.map(person => {
			const profile = people?.get(person.page ?? "");
			return { ...person, expert:!!profile?.expertise, accountVerified:!!profile?.verified, href: profile ? itemPath(profile.slugs.en) : null };
		}),
		waitlist: waitlist?.map(({ page, projects, ...one }) => ({
			...one, href: waited?.has(page ?? "") ? itemPath(waited.get(page ?? "")!.slugs.en) : null,
			projects: projects.flatMap((id) => waited?.get(id) ?? []).map((item) => itemRef(lang, item)),
		})),
		returnTo: privatePage ? HOME : next.replace(/\/(edit|manage)\/?(?=[?#]|$)/, ""),
		email: user ? auth.accountEmail?.() : null,
		kind: adding ? parseKind(destination.searchParams.get("kind")) ?? "project" : null,
		hasDraft: Boolean(session.draft(destination.searchParams.get("draft"))) || session.hasContribution(destination.searchParams.get("draft")),
		methods, accounts,
	};
}

type Result = {
	error: FormError | null;
	accounts: { id: string; name: string }[] | null;
	next: string;
};

export async function action({ request, context }: Route.ActionArgs) {
	const services = getServices(context);
	const form = await readForm(request, services);
	const next = safeInternalPath(form.get("next"), HOME);
	const refuse = (error: FormError) =>
		data<Result>({ error, accounts: null, next }, { status: 400 });

	if (form.has("expertise")) {
		services.protectConversation();
		if (!services.user?.superadmin) throw data(null,{status:403});
		const person = String(form.get("person") ?? "");
		if (!z.uuid().safeParse(person).success && !(services.config.mode==="demo" && ["emile","ruth"].includes(person)))
			return refuse({key:"error.choice"});
		const change = form.get("expertise");
		if (change!=="add" && change!=="remove") return refuse({key:"error.choice"});
		const {error} = await attempt(async()=>{
			await checkRate(services,"edit");
			const lang = requestLang(request);
			const other = lang==="fr" ? "en" : "fr";
			const names = z.object({fr:line(60),en:line(60)}).safeParse({fr:form.get("fr"),en:form.get("en")});
			if (!names.success || !names.data[lang]) throw new DomainError("expert.field_error");
			const field = names.data;
			if (change==="add" && !field[other]) {
				const translated = await services.expertEngine?.({kind:"space",target:"expertise",from:lang,to:other,
					fields:{name:field[lang]},sourceAt:""}).catch(()=>null);
				field[other] = line(60).safeParse(translated?.name).data || field[lang];
			}
			if (!expertise.safeParse(field).success) throw new DomainError("expert.field_error");
			await services.repository.experts.changeExpertise(person,field,change==="remove");
		});
		if (error) return refuse(error);
		services.session.setFlash("edited");
		return redirect(pagePath("signIn",{tab:"admin"})+"#person-"+person,303);
	}
	if (form.has("link")) {
		const { auth, user, session } = services;
		const provider = NETWORKS.find((name) => name === form.get("link"));
		if (!user || !auth.startLink || !provider) throw data(null, { status: 403 });
		try {
			await checkRate(services, "sign_in");
			if (!(await auth.methods()).includes(provider)) return refuse({ key: "error.link_account" });
			const destination = await auth.startLink(provider, user.id);
			session.setLink(next, user.id, provider);
			return redirect(destination, 303);
		} catch {
			return refuse({ key: "error.link_account" });
		}
	}
	if (form.get("intent") === "delete") {
		if (!services.user || !services.repository.deleteAccount) throw data(null, { status: 403 });
		if (form.get("sure") !== "yes") return refuse({ key: "error.delete.unsure" });
		try {
			await checkRate(services, "edit");
			await services.repository.deleteAccount();
		} catch (error) {
			return refuse({ key: error instanceof DomainError ? error.key : "error.account.delete" });
		}
		// The session no longer exists on the server. Discard this browser's cookies too.
		await attempt(() => services.auth.signOut());
		services.session.clear();
		services.session.setFlash("account_deleted");
		throw redirect(HOME, 303);
	}
	if (services.user) throw redirect(pagePath("signIn", { next }), 303);

	// Second step of the demo. In real mode this shortcut does not exist.
	const account = form.get("account");
	if (typeof account === "string") {
		if (!services.auth.chooseAccount || !(await services.auth.chooseAccount(account))) {
			throw data(null, { status: 404 });
		}
		services.session.changeAccount();
		services.session.setFlash("signed_in");
		throw redirect(next, 303);
	}

	const method = SIGN_IN_METHODS.find((name) => name === form.get("method"));
	if (!method || !(await services.auth.methods()).includes(method)) return refuse({ key: "error.sign_in" });
	const typed = form.get("email");
	const email = method === "email" ? z.email().max(254).safeParse(typeof typed === "string" ? typed.trim() : "") : null;
	if (email && !email.success) return refuse({ key: "error.email" });

	const started = await attempt(async () => {
		await checkRate(services, "sign_in");
		return services.auth.startSignIn({ method, email: email?.data });
	});
	if (started.error) return refuse(started.error);
	const step = started.value;
	if (step.kind !== "choose") services.session.setNext(next);
	if (step.kind === "redirect") throw redirect(step.url, 303);
	if (step.kind === "email_sent") {
		services.session.setFlash("email_sent");
		throw redirect(pagePath("signIn", { next }), 303);
	}
	if (step.kind !== "choose") throw new DomainError("error.choice");
	return data<Result>({
		error: null, next, accounts: step.accounts.map(({ id, name }) => ({ id, name })),
	});
}

export default function SignIn({ loaderData, actionData }: Route.ComponentProps) {
	const { lang, t, plural, date } = useTexts();
	const shell = useShell();
	const { user, demo, flash } = shell ?? {};
	const next = actionData?.next ?? loaderData.next;
	const { methods, accounts, kind, hasDraft, email } = loaderData;
	const providers = methods.filter((method) => method !== "email");
	const hidden = (
		<>
			<CsrfField />
			<input type="hidden" name="next" value={next} />
		</>
	);

	const message = flash && (
		<p className="flash" role="status">{t(`flash.${flash}`)}
			{flash === "provider_email" && methods.includes("x") && <>{" "}<WebLink href="https://x.com/settings/email">{t("sign_in.check_x")}</WebLink></>}
		</p>
	);
	if (user) {
		const path = next.split(/[?#]/)[0];
		// Switching from a profile must not reopen the previous person's page.
		const ownProfile = path === user.href || path === user.edit;
		const { directory, admin, connections, waitlist } = loaderData;
		const profile = !directory && !connections && !waitlist;
		return (
			<div className="account-panel">
				<h1>{t("auth.account")}</h1>
				<nav className="tabs expert-tabs" aria-label={t("auth.account")}>
					<ul>
						<li><a aria-current={profile ? "page" : undefined} href={pagePath("signIn", { next })}>{t("admin.profile")}</a></li>
						{!demo && <li><a aria-current={connections ? "page" : undefined} href={pagePath("signIn", { next, tab: "connections" })}>{t("auth.accounts")}</a></li>}
						{admin && <li><a aria-current={directory ? "page" : undefined} href={pagePath("signIn", { next, tab: "admin" })}>{t("admin.title")}</a></li>}
						{admin && <li><a aria-current={waitlist ? "page" : undefined} href={pagePath("signIn", { next, tab: "pro" })}>{t("admin.waitlist")}</a></li>}
					</ul>
				</nav>
				{message}
				{directory && <section>
					<h2>{plural("admin.accounts", directory.length)}</h2>
					{!directory.some(person=>person.expert) && <p className="meta">
						<span className="expert-seal" aria-hidden="true" /> {t("expert.fields_pending")}
					</p>}
					<ErrorText error={actionData?.error} />
					<ul className="account-list">
						{directory.map(person => <li id={"person-"+person.id} key={person.id}>
							<div>{person.href ? <a href={person.href}>{person.name}</a> : person.name}
								{person.accountVerified && <Verified expert={person.expert} />}
							</div>
							<div>{person.email && <a href={person.href ?? "mailto:" + encodeURIComponent(person.email)}>{person.email}</a>}</div>
							{user.id !== person.id && person.href && <a href={messagesPath(person.id)}>{t("admin.message")}</a>}
							{(person.expert || person.fields.length>0) && <div className="admin-expertise">
								{person.fields.map(field=><form key={field.fr} method="post" className="expertise-field">
									<CsrfField />
									<input type="hidden" name="person" value={person.id} />
									<input type="hidden" name="fr" value={field.fr} />
									<input type="hidden" name="en" value={field.en} />
									<span lang={lang}>{field[lang]}</span>
									<button className="as-link" name="expertise" value="remove" aria-label={t("expert.remove_area",{field:field[lang]})}>×</button>
								</form>)}
								{person.expert && person.fields.length<12 && <details>
									<summary>+ {t("expert.new_area")}</summary>
									<form method="post" className="add-expertise">
										<CsrfField />
										<input type="hidden" name="person" value={person.id} />
										{([lang,lang==="fr" ? "en" : "fr"] as const).map(code=><label key={code} className="field">
											{t(code==="fr" ? "expert.area_fr" : "expert.area_en")}
											<input type="text" name={code} lang={code} required={code===lang} maxLength={60}
												placeholder={t(code===lang ? "expert.area_example" : "expert.automatic")} />
										</label>)}
										<button className="primary" name="expertise" value="add">{t("edit.button")}</button>
									</form>
								</details>}
							</div>}
						</li>)}
					</ul>
				</section>}
				{waitlist && <section>
					<h2>{plural("admin.waiting", waitlist.length)}</h2>
					{!waitlist.length && <p className="empty">{t("admin.no_waiting")}</p>}
					<ul className="account-list">
						{waitlist.map((person) => <li key={person.id}>
							<div>{person.href ? <a href={person.href}>{person.name}</a> : person.name}
								<div className="meta"><time dateTime={person.at}>{date(person.at)}</time></div>
							</div>
							<div>{person.email && <a href={"mailto:" + encodeURIComponent(person.email)}>{person.email}</a>}</div>
							{user.id !== person.id && person.href && <a href={messagesPath(person.id)}>{t("admin.message")}</a>}
							{(person.expertise || person.projects.length > 0 || person.prompts > 0) && <div className="admin-expertise">
								{person.expertise && <span>{person.expertise}</span>}
								{person.projects.length > 0 && <span><ItemSeries items={person.projects} /></span>}
								{person.prompts > 0 && <span className="meta">{plural("admin.private_prompts", person.prompts)}</span>}
							</div>}
						</li>)}
					</ul>
				</section>}
				{!directory && !waitlist && <>
				<div className="identity">
					<img src={user.picture} width="56" height="56" alt="" />
					<div>
						<b>{user.name}</b>
						{email && <div className="meta">{email}</div>}
					</div>
				</div>
				<p className="row">
					{user.href && <a href={user.href}>{t("auth.profile")}</a>}
					{user.edit && <a href={user.edit}>{t("profile.title")}</a>}
				</p>
				{!demo && connections && (
					<section id="accounts">
						{(!accounts || !methods.length) && <p>{t("auth.accounts_error")}</p>}
						{actionData?.error?.key === "error.link_account" && <ErrorText error={actionData.error} />}
						<form method="post" className="sign-in providers">
							{hidden}
							{accounts && NETWORKS.map((provider) => {
								const linked = accounts.find((one) => one.provider === provider);
								if (linked) return (
									<div key={provider} className="identity">
										<img src={`/providers/${provider}.svg`} alt="" width="20" height="20" />
										<b>{t(`auth.connected.${provider}`)}</b>
										{linked.handle && <bdi>@{linked.handle}</bdi>}
									</div>
								);
								return methods.includes(provider) && (
									<button key={provider} name="link" value={provider}>
										<img src={`/providers/${provider}.svg`} alt="" width="20" height="20" />
										{t(`auth.link.${provider}`)}
									</button>
								);
							})}
						</form>
					</section>
				)}
				<form method="post" action="/actions/sign-out" className="sign-in">
					<CsrfField />
					<input type="hidden" name="next" value={ownProfile || hasDraft ? HOME : next} />
					<button name="intent" value="switch">{t("auth.switch")}</button>
					<button name="intent" value="logout">{t("auth.sign_out")}</button>
				</form>
				<p><a href={next}>{t("sign_in.back")}</a></p>
				{!demo && profile && (
					<section id="delete-account">
						<h2>{t("auth.delete")}</h2>
						<p>{t("auth.delete_text")}</p>
						<form method="post" action={pagePath("signIn")} className="stack">
							{hidden}
							<label className="choice">
								<input type="checkbox" name="sure" value="yes" required />
								<span>{t("auth.delete_confirm")}</span>
							</label>
							{actionData?.error?.key !== "error.link_account" && <ErrorText error={actionData?.error} />}
							<button name="intent" value="delete">{t("auth.delete")}</button>
						</form>
						{actionData?.error?.key === "error.account.delete" && (
							<p><a href={`mailto:${CONTACT}?subject=${encodeURIComponent(t("auth.delete"))}`}>{CONTACT}</a></p>
						)}
					</section>
				)}
				</>}
			</div>
		);
	}
	if (actionData?.accounts) {
		return (
			<div className="auth-panel">
				<h1>{t("sign_in.choose_title")}</h1>
				<form method="post" className="sign-in">
					{hidden}
					{actionData.accounts.map((account) => (
						<button key={account.id} name="account" value={account.id}>
							{t("sign_in.choose_button", { name: account.name })}
						</button>
					))}
				</form>
			</div>
		);
	}
	return (
		<div className="auth-panel">
			{kind && <p className="eyebrow">{t(`add.link.${kind}`)}</p>}
			<h1>{t("sign_in.title")}</h1>
			{message}
			{actionData?.error && actionData.error.key !== "error.email" && <ErrorText error={actionData.error} />}
			{methods.length === 0 ? (
				<p>{t("sign_in.none")} <a href={pagePath("signIn", { next })}>{t("sign_in.retry")}</a></p>
			) : (
				<p>{t(hasDraft ? "sign_in.draft" : "sign_in.intro")}</p>
			)}
			{providers.length > 0 && (
				<form method="post" className="sign-in providers">
					{hidden}
					{providers.map((method) => (
						<button key={method} name="method" value={method}>
							<img src={`/providers/${method}.svg`} alt="" width="20" height="20" />
							{t(`sign_in.${method}`)}
						</button>
					))}
				</form>
			)}
			{!methods.includes("linkedin_oidc") && <p className="meta upcoming"><img src="/providers/linkedin_oidc.svg" width="18" height="18" alt="" /> LinkedIn · {t("expert.soon")}</p>}
			{methods.includes("email") && (
				<form method="post" className="sign-in">
					{hidden}
					<input type="hidden" name="method" value="email" />
					<Field
						id="email" name="email" type="email"
						label={t(providers.length > 0 ? "sign_in.email_label" : "sign_in.email_only")}
						defaultValue={loaderData.workEmail} placeholder={t("sign_in.email_placeholder")} autoComplete="email" maxLength={254} required
						error={actionData?.error?.key === "error.email" ? actionData.error : undefined}
					/>
					<button className="primary">{t("sign_in.email_button")}</button>
				</form>
			)}
			{methods.includes("google") && !demo && <p className="auth-help">{t("sign_in.google_help")}</p>}
			{methods.length > 0 && (
				<p className="hint">
					<Rich
						k="sign_in.legal"
						terms={<a href={pagePath("terms")}>{t("nav.terms").toLocaleLowerCase(lang)}</a>}
						privacy={<a href={pagePath("privacy")}>{t("nav.privacy")}</a>}
					/>
				</p>
			)}
			{demo && <p className="meta">{t("sign_in.demo")}</p>}
			<p><a href={loaderData.returnTo}>{t(hasDraft ? "sign_in.back_draft" : "sign_in.back")}</a></p>
		</div>
	);
}
