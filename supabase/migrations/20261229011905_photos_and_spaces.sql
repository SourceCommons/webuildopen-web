-- We Build Open: the address of a photo holds the number of a GitHub account. Everyone
-- only learns that there is a photo; the address is given while the photo is shown, and
-- only to its owner once they picked a drawing.

alter table public.profiles add column has_photo boolean generated always as (photo is not null) stored;
revoke select on public.profiles from anon, authenticated;
grant select (id, display_name, lang, item_id, created_at, drawing, has_photo) on public.profiles to anon, authenticated;

create function private.photo_of(profile uuid) returns table (address text, is_shown boolean)
language sql stable security definer set search_path = '' as $$
	select p.photo, p.drawing is null from public.profiles p
	where p.id = photo_of.profile and p.photo is not null and (p.drawing is null or p.id = auth.uid())
$$;
create function public.photo_of(profile uuid) returns table (address text, is_shown boolean)
language sql stable security invoker set search_path = '' as $$
	select * from private.photo_of(profile)
$$;
revoke all on function private.photo_of(uuid), public.photo_of(uuid) from public, anon, authenticated;
grant execute on function private.photo_of(uuid), public.photo_of(uuid) to anon, authenticated;

-- The same as before, with two corrections: the original sent back is never taken for
-- a translation, and the lists of a page are never dropped.
create or replace function private.save_profile(
	lang text, name text, summary text, body text, url text, drawing integer
) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
	page uuid := private.my_page();
	first public.item_texts;
	here public.item_texts;
	has_words boolean := save_profile.summary <> '' or save_profile.body <> '';
	new_words boolean;
begin
	perform 1 from public.items i where i.id = page and i.status = 'published' for update;
	if not found then
		perform private.refuse('error.edit.not_yours');
	end if;
	select * into first from public.item_texts t where t.item_id = page and t.provenance = 'original';
	select * into here from public.item_texts t where t.item_id = page and t.lang = save_profile.lang;
	if here.item_id is null then
		perform private.refuse('error.item.unknown');
	end if;
	-- While a translation is awaited, the form shows the original: sending it back as it
	-- was is not a translation, even if the machine brought one in the meantime.
	new_words := (save_profile.summary, save_profile.body) is distinct from (here.summary, here.body)
		and (
			here.provenance in ('original', 'reviewed')
			or (save_profile.summary, save_profile.body) is distinct from (first.summary, first.body)
		);

	if first.lang <> here.lang and first.summary = '' and first.body = '' and has_words then
		-- An account starts with an empty text in English. The language of the first
		-- words becomes the original, so that the other one gets translated.
		delete from public.item_texts t where t.item_id = page;
		insert into public.item_texts (item_id, lang, provenance, title, summary, body, already, todo, updated_by)
		values (
			page, here.lang, 'original', save_profile.name, save_profile.summary, save_profile.body,
			coalesce(nullif(here.already, ''), first.already), coalesce(nullif(here.todo, ''), first.todo), auth.uid()
		);
		insert into public.slug_redirects (lang, slug, item_id)
		select t.lang, former.slug, page
		from public.item_texts t
		join (values (first.lang::text, first.slug), (here.lang::text, here.slug)) as former (lang, slug)
			on former.lang = t.lang and former.slug <> t.slug
		where t.item_id = page
		on conflict on constraint slug_redirects_pkey do update set item_id = excluded.item_id;
		delete from public.slug_redirects r using public.item_texts t
		where t.item_id = page and r.lang = t.lang and r.slug = t.slug;
		insert into public.revisions (item_id, author, kind, lang, before, after)
		values (
			page, auth.uid(), 'text_edited', here.lang,
			jsonb_build_object('title', here.title, 'summary', here.summary, 'body', here.body),
			jsonb_build_object('title', save_profile.name, 'summary', save_profile.summary, 'body', save_profile.body)
		);
		if save_profile.name !~ '@' then
			update public.profiles p set display_name = save_profile.name where p.id = auth.uid();
		end if;
	else
		if new_words then
			update public.item_texts t
			set title = save_profile.name, summary = save_profile.summary, body = save_profile.body
			where t.item_id = page and t.lang = here.lang;
		end if;
		-- A name is the same in every language. The one that a machine wrote follows
		-- without being taken for the words of a person.
		update public.item_texts t set title = save_profile.name
		where t.item_id = page and t.title <> save_profile.name and t.provenance in ('original', 'reviewed');
		update public.item_texts t set title = save_profile.name, translated_at = o.updated_at
		from public.item_texts o
		where o.item_id = page and o.provenance = 'original' and (o.summary, o.body) = (first.summary, first.body)
			and t.item_id = page and t.provenance = 'automatic' and t.title <> save_profile.name
			and t.translated_at = first.updated_at;
		-- A language left empty since the account was created waits for its translation.
		if here.provenance = 'original' and has_words then
			perform private.wait_for_translation(page, t.lang) from public.item_texts t
			where t.item_id = page and t.provenance = 'reviewed'
				and t.summary = '' and t.body = '' and t.already = '' and t.todo = '';
		end if;
	end if;

	update public.items i set url = save_profile.url::public.https_url
	where i.id = page and i.url is distinct from save_profile.url;
	update public.profiles p set drawing = save_profile.drawing where p.id = auth.uid();
end
$$;

-- Spaces -----------------------------------------------------------------------------
-- A space is a word people put on what they add, with a page of its own at a short
-- address: webuildopen.com/cartes. It exists as soon as someone uses it.

alter table public.communities
	drop constraint communities_id_check,
	add constraint communities_id_check check (id ~ '^[[:alnum:]][[:alnum:]-]{0,39}$' and id = lower(id)),
	add column lang public.writing_lang not null default 'en',
	add column created_by uuid references public.profiles (id) on delete set null;
alter table public.community_texts
	drop constraint community_texts_slug_check,
	add constraint community_texts_slug_check check (slug ~ '^[[:alnum:]][[:alnum:]-]{0,39}$' and slug = lower(slug)),
	-- The name as typed, until the machine translates it.
	add column is_pending boolean not null default false;

create trigger slow_down before insert on public.communities
	for each row execute function private.slow_down('created_by', '10');

-- Same list as RESERVED_SLUGS in app/lib/i18n/paths.ts.
create or replace function private.reserved_slugs() returns text[]
language sql immutable parallel safe set search_path = '' as $$
	select array[
		'demandes', 'requests', 'projets', 'projects', 'ressources', 'resources', 'standards',
		'personnes', 'people', 'espaces', 'spaces', 'ajouter', 'add', 'recherche', 'search',
		'modifications', 'changes', 'connexion', 'sign-in', 'a-propos', 'about', 'historique', 'history',
		'modifier', 'edit', 'manques', 'missing', 'gens', 'changements',
		'fr', 'en', 'actions', 'admin', 'api', 'assets', 'auth', 'demo', 'drawings', 'photos',
		'favicon.ico', 'index', 'new', 'nouveau', 'robots.txt', 'sitemap.xml'
	]
$$;

-- Words that the site may need one day at webuildopen.com/word, languages included.
-- Same list as RESERVED_SPACES in app/lib/domain/spaces.ts.
create function private.reserved_spaces() returns text[]
language sql immutable parallel safe set search_path = '' as $$
	select private.reserved_slugs() || array[
		'login', 'logout', 'sign-up', 'inscription', 'contact', 'security', 'securite', 'privacy',
		'confidentialite', 'legal', 'mentions-legales', 'terms', 'conditions', 'help', 'aide', 'support',
		'docs', 'documentation', 'blog', 'account', 'compte', 'settings', 'parametres', 'profile',
		'profil', 'status', 'pricing', 'tarifs', 'team', 'equipe', 'moderation', 'report', 'static',
		'public', 'well-known', 'www', 'mail', 'webuildopen', 'we-build-open', 'ar', 'de', 'es', 'it',
		'ja', 'nl', 'pl', 'pt', 'ro', 'tr', 'uk', 'vi', 'zh'
	]
$$;
revoke all on function private.reserved_spaces() from public;

-- The spaces that hold something, the busiest first.
create view public.space_cards with (security_invoker = true) as
select
	c.id, used.uses,
	(
		select coalesce(jsonb_agg(jsonb_build_object('lang', t.lang, 'slug', t.slug, 'name', t.name)), '[]'::jsonb)
		from public.community_texts t where t.community_id = c.id
	) as texts
from public.communities c
cross join lateral (
	select count(*) as uses from public.item_communities u
	join public.items i on i.id = u.item_id where u.community_id = c.id
) used
where used.uses > 0;
grant select on public.space_cards to anon, authenticated;

-- Replaces the spaces of an item, from the names someone typed. A name already known,
-- in any language, leads to the same space.
create function private.set_spaces(item uuid, names text[], lang text) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
	typed text;
	key text;
	space text;
	wanted text[] := '{}';
begin
	-- Whoever added a page chooses, until someone looks after it.
	if auth.uid() is null or not (
		private.is_maintainer(set_spaces.item)
		or (private.wrote_item(set_spaces.item) and not private.has_maintainer(set_spaces.item))
	) then
		perform private.refuse('error.edit.not_yours');
	end if;
	if cardinality(names) > 5 then
		perform private.refuse('error.spaces.many');
	end if;
	-- Two people may bring the same spaces at the same moment: always locked in the same order.
	perform pg_advisory_xact_lock(hashtextextended('space/' || one.key, 0))
	from (select distinct private.slugify(n) as key from unnest(names) as n order by 1) as one;
	foreach typed in array names loop
		typed := btrim(regexp_replace(typed, '\s+', ' ', 'g'));
		key := private.slugify(typed);
		if key = '' or char_length(typed) > 40 or char_length(key) > 40
			or key = any (private.reserved_spaces()) then
			perform private.refuse('error.spaces.name');
		end if;
		select t.community_id into space from public.community_texts t
		where t.slug = key or t.community_id = key or private.fold(t.name) = private.fold(typed)
		order by t.community_id = key desc, t.community_id limit 1;
		if space is null then
			insert into public.communities (id, lang, created_by) values (key, set_spaces.lang, auth.uid());
			insert into public.community_texts (community_id, lang, slug, name, is_pending)
			select key, site.lang, key, typed, site.lang <> set_spaces.lang from unnest(array['fr', 'en']) as site (lang);
			space := key;
		end if;
		wanted := wanted || space;
	end loop;
	delete from public.item_communities u where u.item_id = set_spaces.item and u.community_id <> all (wanted);
	insert into public.item_communities (item_id, community_id)
	select set_spaces.item, one from unnest(wanted) as one on conflict do nothing;
end
$$;
-- The only way in from now on: it counts, checks the names and the rights.
revoke insert, delete on public.item_communities from authenticated;
drop policy "Authors and maintainers choose communities" on public.item_communities;
drop policy "Maintainers leave communities" on public.item_communities;

create function public.set_spaces(item uuid, names text[], lang text) returns void
language sql security invoker set search_path = '' as $$
	select private.set_spaces(item, names, lang)
$$;
revoke all on function private.set_spaces(uuid, text[], text), public.set_spaces(uuid, text[], text)
	from public, anon, authenticated;
grant execute on function private.set_spaces(uuid, text[], text), public.set_spaces(uuid, text[], text)
	to authenticated;

create or replace function private.add_item(item jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	new_id uuid := gen_random_uuid();
begin
	insert into public.items (id, type, is_missing, url, license, created_by)
	values (
		new_id, item ->> 'type', (item ->> 'isMissing')::boolean, item ->> 'url', item ->> 'license', auth.uid()
	);
	insert into public.item_texts (item_id, lang, provenance, title, summary)
	values (new_id, item ->> 'lang', 'original', item ->> 'title', item ->> 'summary');
	if jsonb_array_length(coalesce(item -> 'spaces', '[]')) > 0 then
		perform private.set_spaces(
			new_id, array(select jsonb_array_elements_text(item -> 'spaces')), item ->> 'lang'
		);
	end if;
	return new_id;
end
$$;

-- The names of spaces wait in the same line as the other texts. They have no number of
-- their own, so one is worked out from their address.
create function private.space_target(id text) returns uuid
language sql immutable parallel safe set search_path = '' as $$
	select md5('space/' || id)::uuid
$$;

create or replace function private.waiting_translations(me uuid)
returns table (kind text, target uuid, lang text, source_lang text, source_at timestamptz, fields jsonb)
language sql stable security definer set search_path = '' as $$
	select 'item', i.id, t.lang::text, o.lang::text, o.updated_at, jsonb_build_object(
		'title', o.title, 'summary', o.summary, 'body', o.body, 'already', o.already, 'todo', o.todo
	)
	from public.items i
	join public.item_texts o on o.item_id = i.id and o.provenance = 'original' and o.title <> ''
	join public.item_texts t on t.item_id = i.id and t.lang in ('fr', 'en') and t.lang <> o.lang
	where i.status = 'published'
		and (t.provenance = 'pending' or (t.provenance = 'automatic' and t.translated_at is distinct from o.updated_at))
		and private.may_edit(i.id)
		and (i.created_by = me or o.updated_by = me or private.is_maintainer(i.id))
	union all
	select 'message', m.id, site.lang, o.lang::text, m.created_at, jsonb_build_object('text', o.body)
	from public.messages m
	join public.message_texts o on o.message_id = m.id and o.provenance = 'original'
	cross join unnest(array['fr', 'en']) as site (lang)
	where m.author = me and m.status = 'published' and site.lang <> o.lang
		and not exists (select 1 from public.message_texts x where x.message_id = m.id and x.lang = site.lang)
	union all
	select 'space', private.space_target(c.id), t.lang::text, c.lang::text, c.created_at, jsonb_build_object('name', t.name)
	from public.communities c
	join public.community_texts t on t.community_id = c.id and t.is_pending
	where c.created_by = me and exists (select 1 from public.item_communities u where u.community_id = c.id)
	order by 5 desc
$$;

create or replace function private.save_translation(
	kind text, target uuid, lang text, source_at timestamptz, fields jsonb
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
	run bigint;
	named text := left(btrim(fields ->> 'name'), 40);
begin
	select r.id into run from private.translation_runs r
	where r.profile_id = auth.uid() and r.target = save_translation.target
		and r.lang = save_translation.lang and r.done_at is null
	order by r.id desc limit 1;
	if run is null or not exists (
		select 1 from private.waiting_translations(auth.uid()) w
		where w.kind = save_translation.kind and w.target = save_translation.target
			and w.lang = save_translation.lang and w.source_at = save_translation.source_at
	) then
		return false;
	end if;
	if kind = 'item' then
		update public.item_texts t set
			title = fields ->> 'title', summary = fields ->> 'summary', body = fields ->> 'body',
			already = fields ->> 'already', todo = fields ->> 'todo',
			provenance = 'automatic', translated_at = save_translation.source_at
		-- Asked again here: someone may be saving their own version right now.
		where t.item_id = save_translation.target and t.lang = save_translation.lang
			and t.provenance in ('pending', 'automatic');
		if not found then
			return false;
		end if;
	elsif kind = 'space' then
		-- Only the name follows the language: the address stays the same everywhere.
		-- A name that means another space, or that nobody could type, is left as it was.
		update public.community_texts t set is_pending = false, name = case
			when private.slugify(named) = '' or named ~ '[,;#]' or private.slugify(named) = any (private.reserved_spaces())
				or exists (
					select 1 from public.community_texts x where x.community_id <> t.community_id
						and (private.slugify(named) in (x.community_id, x.slug) or private.fold(x.name) = private.fold(named))
				) then t.name
			else named
		end
		where private.space_target(t.community_id) = save_translation.target and t.lang = save_translation.lang
			and t.is_pending;
		if not found then
			return false;
		end if;
	else
		insert into public.message_texts (message_id, lang, provenance, body)
		values (save_translation.target, save_translation.lang, 'automatic', fields ->> 'text')
		on conflict do nothing;
	end if;
	update private.translation_runs set done_at = clock_timestamp(), result = fields where id = run;
	return true;
end
$$;
revoke all on function private.space_target(text) from public;
