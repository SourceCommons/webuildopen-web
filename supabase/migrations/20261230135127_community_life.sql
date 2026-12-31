-- Members of communities, declared uses and reviews, and the address of the roadmap.

-- Addresses --------------------------------------------------------------------

-- Same list as RESERVED_SLUGS in app/lib/i18n/paths.ts.
create or replace function private.reserved_slugs() returns text[]
language sql immutable parallel safe set search_path = '' as $$
	select array[
		'demandes', 'requests', 'projets', 'projects', 'ressources', 'resources', 'standards',
		'personnes', 'people', 'communautes', 'communities', 'espaces', 'spaces', 'ajouter', 'add', 'recherche', 'search',
		'modifications', 'changes', 'nouveautes', 'news', 'connexion', 'sign-in', 'a-propos', 'about',
		'feuille-de-route', 'roadmap', 'confidentialite', 'privacy', 'conditions', 'terms',
		'historique', 'history', 'modifier', 'edit', 'manques', 'missing', 'gens', 'changements',
		'fr', 'en', 'actions', 'admin', 'api', 'assets', 'auth', 'demo', 'drawings', 'photos',
		'favicon.ico', 'index', 'new', 'nouveau', 'robots.txt', 'sitemap.xml'
	]
$$;

-- Same list as RESERVED_SPACES in app/lib/domain/spaces.ts.
create or replace function private.reserved_spaces() returns text[]
language sql immutable parallel safe set search_path = '' as $$
	select private.reserved_slugs() || array[
		'feed', 'login', 'logout', 'sign-up', 'inscription', 'contact', 'security', 'securite', 'privacy',
		'confidentialite', 'legal', 'mentions-legales', 'terms', 'conditions', 'help', 'aide', 'support',
		'docs', 'documentation', 'blog', 'account', 'compte', 'settings', 'parametres', 'profile',
		'profil', 'status', 'pricing', 'tarifs', 'team', 'equipe', 'moderation', 'report', 'static',
		'public', 'well-known', 'www', 'mail', 'webuildopen', 'we-build-open', 'ar', 'de', 'es', 'it',
		'ja', 'nl', 'pl', 'pt', 'ro', 'tr', 'uk', 'vi', 'zh'
	]
$$;

-- Communities ------------------------------------------------------------------

-- Belonging to a community is public, like what one writes there.
create table public.community_members (
	community_id text not null references public.communities (id) on delete cascade,
	profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
	created_at timestamptz not null default now(),
	primary key (community_id, profile_id)
);
create index community_members_by_profile on public.community_members (profile_id, created_at);
alter table public.community_members enable row level security;
revoke all on public.community_members from public, anon, authenticated;
grant select on public.community_members to anon, authenticated;
grant insert (community_id, profile_id), delete on public.community_members to authenticated;
create policy "Anyone reads who belongs to a community" on public.community_members
	for select to anon, authenticated using (true);
create policy "People join under their own name" on public.community_members
	for insert to authenticated with check (profile_id = (select auth.uid()));
create policy "People leave by themselves" on public.community_members
	for delete to authenticated using (profile_id = (select auth.uid()));
create trigger slow_down before insert on public.community_members
	for each row execute function private.slow_down('profile_id', '20');

create or replace view public.space_cards with (security_invoker = true) as
select
	c.id, used.uses,
	(
		select coalesce(jsonb_agg(jsonb_build_object('lang', t.lang, 'slug', t.slug, 'name', t.name)), '[]'::jsonb)
		from public.community_texts t where t.community_id = c.id
	) as texts,
	(select count(*) from public.community_members m where m.community_id = c.id) as members
from public.communities c
cross join lateral (
	select count(*) as uses from public.item_communities u
	join public.items i on i.id = u.item_id where u.community_id = c.id
) used
where used.uses > 0;

-- Uses and reviews -------------------------------------------------------------

alter table public.revisions drop constraint revisions_kind_check,
	add constraint revisions_kind_check check (kind in (
		'created', 'text_edited', 'image_edited', 'address_edited', 'linked', 'use_confirmed', 'built', 'message_added',
		'use_declared', 'review_added'
	));

-- Who says they use a page. The review itself is an ordinary message: it is translated,
-- edited, reported and hidden like the others. Only the functions below reach this table.
create table private.uses (
	item_id uuid not null references public.items (id) on delete cascade,
	profile_id uuid not null references public.profiles (id) on delete cascade,
	message_id uuid unique references public.messages (id) on delete set null,
	-- What the person agreed to show, never read without checking it again.
	domain text,
	created_at timestamptz not null default now(),
	primary key (item_id, profile_id)
);
create index uses_by_profile on private.uses (profile_id);
alter table private.uses enable row level security;
revoke all on private.uses from public, anon, authenticated;

-- An address that anyone can open says nothing about an organization.
create function private.is_shared_mailbox(domain text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
	select domain ~ '^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|rocketmail|aol|gmx|yandex|protonmail|tutanota|tuta|tutamail|zoho|zohomail|fastmail|hushmail|mailbox|posteo|icloud|yopmail|mailinator|guerrillamail)[.]((co|com)[.][a-z]{2}|[a-z]{2,4})$'
		or domain ~ '(^|[.])(noreply[.]github|privaterelay[.]appleid|relay[.]firefox)[.]com$'
		or domain = any (array[
			'me.com', 'mac.com', 'proton.me', 'pm.me', 'windowslive.com', 'aim.com', 'sent.com', 'consultant.com', 'engineer.com',
			'juno.com', 'netzero.net', 'mailo.com', 'netcourrier.com', 'caramail.fr', 'yeah.net', '139.com', 'aliyun.com', 'vip.qq.com',
			'ya.ru', 'op.pl', 'vp.pl', 'centrum.cz', 'email.cz', 'freemail.hu', 'tin.it', 'fastwebnet.it', 'online.de', 'magenta.de',
			'tiscali.co.uk', 'blueyonder.co.uk', 'btopenworld.com', 'planet.nl', 'hetnet.nl', 'scarlet.be', 'hispeed.ch',
			'globo.com', 'ig.com.br', 'sapo.pt', 'centurylink.net', 'frontier.com', 'windstream.net', 'iinet.net.au',
			'globetrotter.net', 'cgocable.ca', 'sasktel.net', 'mts.net', 'hey.com', 'duck.com', 'mail.com', 'email.com', 'passport.com', 'usa.com',
			'orange.fr', 'wanadoo.fr', 'free.fr', 'sfr.fr', 'neuf.fr', 'bbox.fr', 'laposte.net', 'web.de', 'freenet.de', 'bluewin.ch',
			'libero.it', 'virgilio.it', 'tiscali.it', 'email.it', 'qq.com', 'naver.com', 'keemail.me', 'cock.li', 'riseup.net', 'disroot.org', 'autistici.org',
			'163.com', '126.com', 'sina.com', 'sohu.com', 'foxmail.com', 'daum.net', 'hanmail.net', 'nate.com', 'rediffmail.com',
			'mail.ru', 'inbox.ru', 'list.ru', 'bk.ru', 'rambler.ru', 'ukr.net', 'seznam.cz', 'wp.pl', 'o2.pl', 'onet.pl', 'interia.pl', 'abv.bg',
			'club-internet.fr', 'numericable.fr', 'aliceadsl.fr', 'voila.fr', 'cegetel.net', 'noos.fr', 'ik.me', 'ikmail.com',
			'skynet.be', 'telenet.be', 'proximus.be', 'ziggo.nl', 'kpnmail.nl', 'xs4all.nl', 't-online.de', 'arcor.de', 'alice.it',
			'videotron.ca', 'videotron.qc.ca', 'bell.net', 'sympatico.ca', 'rogers.com', 'shaw.ca', 'telus.net', 'cogeco.ca', 'eastlink.ca',
			'comcast.net', 'verizon.net', 'att.net', 'sbcglobal.net', 'bellsouth.net', 'cox.net', 'charter.net', 'earthlink.net', 'optonline.net',
			'btinternet.com', 'sky.com', 'virginmedia.com', 'talktalk.net', 'ntlworld.com', 'bigpond.com', 'optusnet.com.au', 'xtra.co.nz',
			'uol.com.br', 'bol.com.br', 'terra.com.br', 'telefonica.net', 'docomo.ne.jp', 'ezweb.ne.jp', 'softbank.ne.jp',
			'mozmail.com', 'simplelogin.com', 'simplelogin.co', 'aleeas.com', 'slmail.me', 'anonaddy.com', 'anonaddy.me', 'addy.io',
			'10minutemail.com', 'temp-mail.org', 'sharklasers.com', 'trashmail.com', 'dispostable.com', 'maildrop.cc'
		])
$$;

-- The domain of the email that a sign-in service confirmed for this account. Never the
-- address, and never for someone else: only the functions below may ask.
create function private.confirmed_domain(account uuid) returns text
language sql stable security definer set search_path = '' as $$
	select found.domain from (
		select substring(lower(u.email) from '[^@]+$') as domain
		from auth.users u
		where u.id = account and u.email_confirmed_at is not null and u.deleted_at is null
			and (u.banned_until is null or u.banned_until <= now())
			and exists (
				select from auth.identities i
				where i.user_id = u.id and i.provider in ('google', 'github')
					and lower(i.identity_data ->> 'email') = lower(u.email)
					and lower(i.identity_data ->> 'email_verified') = 'true'
			)
	) found
	where found.domain ~ '^[a-z0-9-]+([.][a-z0-9-]+)+$' and char_length(found.domain) <= 100
		and not private.is_shared_mailbox(found.domain)
$$;

create function private.my_domain() returns text
language sql stable security definer set search_path = '' as $$
	select private.confirmed_domain(auth.uid())
$$;
create function public.my_domain() returns text
language sql stable security invoker set search_path = '' as $$ select private.my_domain() $$;

-- Whoever looks after a page or contributes to it does not review it.
create function private.is_on_team(work uuid, account uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (select from private.team t where t.page = work and t.person = account)
		or exists (select from public.item_maintainers m where m.item_id = work and m.profile_id = account)
$$;

-- The domain is shown while it is still the one of the account, and the one they agreed to.
create function private.uses_of(work uuid)
returns table (profile_id uuid, message_id uuid, domain text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
	select u.profile_id, m.id,
		case when u.domain is not null and u.domain = private.confirmed_domain(u.profile_id) then u.domain end, u.created_at
	from private.uses u
	join public.items i on i.id = u.item_id and i.status = 'published'
	left join public.messages m on m.id = u.message_id and m.status = 'published'
	where u.item_id = work and not private.is_on_team(work, u.profile_id)
	-- One's own use always comes, however long the list.
	order by u.profile_id is not distinct from auth.uid() desc, u.created_at, u.profile_id limit 200
$$;
create function public.uses_of(work uuid)
returns table (profile_id uuid, message_id uuid, domain text, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from private.uses_of(work) $$;

create function private.declare_use(work uuid, lang text, body text, shown_domain text) returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.require_account();
	words text := nullif(btrim(declare_use.body), '');
	mine private.uses;
	review uuid;
	is_new boolean;
begin
	perform from public.items i
	where i.id = work and i.status = 'published' and not i.is_missing
		and i.type in ('project', 'code', 'data', 'api', 'model')
	for share;
	if not found then perform private.refuse('error.item.unknown'); end if;
	if private.is_on_team(work, me) then perform private.refuse('error.use.own'); end if;
	-- Agreeing covers the domain that was on the screen, and no other.
	if shown_domain is distinct from private.confirmed_domain(me) then shown_domain := null; end if;

	insert into private.uses (item_id, profile_id) values (work, me) on conflict do nothing;
	is_new := found;
	select * into mine from private.uses u where u.item_id = work and u.profile_id = me for update;
	-- Taken back at the same moment, from another window.
	if not found then perform private.refuse('error.use.unknown'); end if;
	if mine.message_id is not null and words is not null then
		perform private.refuse(case when exists (
			select from public.messages m where m.id = mine.message_id and m.status = 'published'
		) then 'error.use.reviewed' else 'error.use.hidden' end);
	end if;
	if words is not null then
		review := gen_random_uuid();
		insert into public.messages (id, item_id, author) values (review, work, me);
		insert into public.message_texts (message_id, lang, provenance, body)
		values (review, declare_use.lang, 'original', words);
		delete from public.revisions r where r.id = (
			select max(x.id) from public.revisions x where x.item_id = work and x.author = me and x.kind = 'message_added'
		);
	end if;
	update private.uses u set domain = shown_domain, message_id = coalesce(review, u.message_id)
	where u.item_id = work and u.profile_id = me;
	-- One line in the history, whatever the order of the two steps.
	if is_new or review is not null then
		delete from public.revisions r where r.item_id = work and r.author = me and r.kind in ('use_declared', 'review_added');
		insert into public.revisions (item_id, author, kind)
		values (work, me, case when review is null then 'use_declared' else 'review_added' end);
	end if;
end
$$;
create function public.declare_use(work uuid, lang text, body text, shown_domain text) returns void
language sql security invoker set search_path = '' as $$ select private.declare_use(work, lang, body, shown_domain) $$;

-- Taking a use back leaves nothing behind: neither the review nor its line in the history.
create function private.withdraw_use(work uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.require_account();
	review uuid;
	since timestamptz;
begin
	delete from private.uses u where u.item_id = work and u.profile_id = me returning u.message_id, u.created_at into review, since;
	if not found then perform private.refuse('error.use.unknown'); end if;
	-- What leaves no trace cannot be counted: waiting a minute stops the back and forth.
	if since > now() - interval '1 minute' then perform private.refuse('error.too_fast'); end if;
	-- What moderation hid stays, with its reports.
	delete from public.messages m where m.id = review and m.author = me and m.status = 'published';
	delete from public.revisions r where r.item_id = work and r.author = me and r.kind in ('use_declared', 'review_added');
end
$$;
create function public.withdraw_use(work uuid) returns void
language sql security invoker set search_path = '' as $$ select private.withdraw_use(work) $$;

-- Joining the team of a page ends one's use of it, so that the public history never points at
-- a hidden manager. The words stay in the discussion, like any other message.
create function private.end_own_use() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	delete from private.uses u where u.item_id = new.page and u.profile_id = new.person;
	if found then
		delete from public.revisions r
		where r.item_id = new.page and r.author = new.person and r.kind in ('use_declared', 'review_added');
	end if;
	return null;
end
$$;
create trigger end_own_use after insert or update of person on private.team
	for each row when (new.person is not null) execute function private.end_own_use();

revoke all on function
	private.end_own_use(), private.is_shared_mailbox(text), private.confirmed_domain(uuid), private.is_on_team(uuid, uuid),
	private.my_domain(), public.my_domain(), private.uses_of(uuid), public.uses_of(uuid),
	private.declare_use(uuid, text, text, text), public.declare_use(uuid, text, text, text),
	private.withdraw_use(uuid), public.withdraw_use(uuid)
	from public, anon, authenticated;
grant execute on function private.uses_of(uuid), public.uses_of(uuid) to anon, authenticated;
grant execute on function
	private.my_domain(), public.my_domain(),
	private.declare_use(uuid, text, text, text), public.declare_use(uuid, text, text, text),
	private.withdraw_use(uuid), public.withdraw_use(uuid)
	to authenticated;

-- News -------------------------------------------------------------------------

-- What others did around one's own pages, where one wrote, and in one's communities.
create or replace function public.my_news(max_results integer default 50) returns setof public.revisions
language sql stable security invoker set search_path = '' as $$
	with mine as (
		select m.item_id as id from public.item_maintainers m where m.profile_id = auth.uid()
		union select i.id from public.items i where i.created_by = auth.uid()
	), followed as (
		select m.item_id as id from public.messages m where m.author = auth.uid()
	)
	select r.* from public.revisions r
	where auth.uid() is not null and r.author is distinct from auth.uid()
		and (
			(r.kind <> 'created' and (
				r.item_id in (select id from mine) or r.other_item in (select id from mine)
				or (r.kind in ('message_added', 'built') and r.item_id in (select id from followed))
			))
			or (r.kind = 'created' and exists (
				select from public.item_communities c
				join public.community_members m on m.community_id = c.community_id
				where c.item_id = r.item_id and m.profile_id = auth.uid() and r.created_at > m.created_at
			))
		)
	order by r.id desc limit least(max_results, 200)
$$;
