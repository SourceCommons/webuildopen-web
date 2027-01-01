-- A request can become a group build, then go live. Closing keeps the stage it had, so that
-- reopening the page brings it back. Only the functions below write these columns.
alter table public.items
	add column stage text check (stage in ('build', 'live')),
	add column outcome text check (outcome in ('solved', 'moved', 'stopped')),
	add column moved_url text check (moved_url ~ '^https://' and char_length(moved_url) <= 500),
	add constraint stage_matches_page check (stage is null or (stage = 'build') = is_missing),
	add constraint only_moved_has_address check ((moved_url is not null) = (outcome is not distinct from 'moved'));

-- Requests that already found their answer are live.
update public.items i set stage = 'live'
where not i.is_missing and exists (select from public.revisions r where r.item_id = i.id and r.kind = 'built');

-- "Done when" says how a group build ends.
alter table public.item_texts
	add column goal text not null default '' check (char_length(goal) <= 200),
	drop constraint pending_is_empty,
	add constraint pending_is_empty check (case when provenance = 'pending'
		then title = '' and summary = '' and body = '' and already = '' and todo = '' and goal = ''
		else title <> '' end);
grant update (goal) on public.item_texts to authenticated;

alter table public.revisions drop constraint revisions_kind_check,
	add constraint revisions_kind_check check (kind in (
		'created', 'text_edited', 'image_edited', 'address_edited', 'linked', 'use_confirmed', 'built', 'message_added',
		'use_declared', 'review_added', 'type_edited', 'stage_changed'
	));

create or replace function private.reserved_slugs() returns text[]
language sql immutable parallel safe set search_path = '' as $$
	select array[
		'demandes', 'requests', 'chantiers', 'group-builds', 'projets', 'projects', 'ressources', 'resources', 'standards',
		'personnes', 'people', 'communautes', 'communities', 'espaces', 'spaces', 'ajouter', 'add', 'recherche', 'search',
		'modifications', 'changes', 'nouveautes', 'news', 'connexion', 'sign-in', 'a-propos', 'about',
		'feuille-de-route', 'roadmap', 'confidentialite', 'privacy', 'conditions', 'terms',
		'historique', 'history', 'modifier', 'edit', 'manques', 'missing', 'gens', 'changements',
		'fr', 'en', 'actions', 'admin', 'api', 'assets', 'auth', 'demo', 'drawings', 'photos',
		'favicon.ico', 'index', 'new', 'nouveau', 'robots.txt', 'sitemap.xml'
	]
$$;

-- An address makes a request or a group build go live.
create or replace function private.guard_item() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if new.status <> old.status and auth.uid() is not null and not private.is_moderator() then
		perform private.refuse('error.edit.not_yours');
	end if;
	if new.is_missing and not old.is_missing then
		perform private.refuse('error.built.already');
	end if;
	if new.type <> old.type and new.is_missing = old.is_missing then
		if old.is_missing or old.type not in ('project','code','data','api','model')
			or new.type not in ('project','code','data','api','model') then
			perform private.refuse('error.type');
		end if;
		if new.type <> 'project' then
			if new.url is null then perform private.refuse('error.edit.resource_url'); end if;
			if exists (select 1 from public.links where from_item = old.id and verb = 'needs') then
				perform private.refuse('error.edit.needs');
			end if;
		end if;
		insert into public.revisions (item_id, author, kind) values (new.id, auth.uid(), 'type_edited');
	end if;
	if old.is_missing and not new.is_missing then
		if new.url is null then perform private.refuse('error.url'); end if;
		if old.outcome is not null then perform private.refuse('error.stage.closed'); end if;
		new.stage := 'live';
	end if;
	new.updated_at := now();
	return new;
end
$$;

-- A project no longer joins a request that is closed.
create function private.guard_need() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if exists (select from public.items i where i.id = new.to_item and i.outcome is not null) then
		perform private.refuse('error.stage.closed');
	end if;
	return new;
end
$$;
revoke all on function private.guard_need() from public;
create trigger guard_need before insert on public.links for each row when (new.verb = 'needs')
	execute function private.guard_need();

-- Keep the sentence in the history, in mentions and in translations. An empty one is left out:
-- the version of the site that is online while this file is installed does not know it.
create function private.text_fields(t public.item_texts) returns jsonb
language sql immutable set search_path = '' as $$
	select jsonb_build_object(
		'title', t.title, 'summary', t.summary, 'body', t.body, 'already', t.already, 'todo', t.todo
	) || case when t.goal = '' then '{}'::jsonb else jsonb_build_object('goal', t.goal) end
$$;
revoke all on function private.text_fields(public.item_texts) from public;

create or replace function private.record_text() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	old_fields jsonb;
	new_fields jsonb := private.text_fields(new);
begin
	if tg_op = 'INSERT' then
		-- Both languages of the site need an address, even before a translation.
		if new.provenance = 'original' then
			insert into public.item_texts (item_id, lang, provenance, updated_by)
			select new.item_id, site.lang, 'pending', new.updated_by
			from unnest(array['fr', 'en']) as site (lang) where site.lang <> new.lang
			on conflict do nothing;
		end if;
		return null;
	end if;

	old_fields := private.text_fields(old);
	if new.slug is distinct from old.slug then
		delete from public.slug_redirects where lang = new.lang and slug = new.slug;
		insert into public.slug_redirects (lang, slug, item_id) values (old.lang, old.slug, old.item_id)
		on conflict (lang, slug) do update set item_id = excluded.item_id;
	end if;
	-- The history says what people did: the machine only follows them.
	if new.translated_at is distinct from old.translated_at then
		return null;
	end if;
	if new_fields <> old_fields then
		insert into public.revisions (item_id, author, kind, lang, before, after)
		values (new.item_id, auth.uid(), 'text_edited', new.lang, old_fields, new_fields);
	end if;
	-- Renaming one's own page renames the account shown next to messages.
	if new.title <> old.title and new.title !~ '@' then
		update public.profiles set display_name = new.title
		where item_id = new.item_id and id = auth.uid();
	end if;
	return null;
end
$$;
drop trigger record_text on public.item_texts;
create trigger record_text after insert or update of title, summary, body, already, todo, goal on public.item_texts
	for each row execute function private.record_text();
drop trigger prepare_text on public.item_texts;
create trigger prepare_text before insert or update of item_id, lang, title, summary, body, already, todo, goal on public.item_texts
	for each row execute function private.prepare_text();

create or replace function private.waiting_translations(me uuid)
returns table (kind text, target uuid, lang text, source_lang text, source_at timestamptz, fields jsonb)
language sql stable security definer set search_path = '' as $$
	select 'item', i.id, t.lang::text, o.lang::text, o.updated_at, private.text_fields(o)
	from public.items i
	join public.item_texts o on o.item_id = i.id and o.provenance = 'original' and o.title <> ''
	join public.item_texts t on t.item_id = i.id and t.lang in ('fr', 'en') and t.lang <> o.lang
	where i.status = 'published'
		and (t.provenance = 'pending' or (t.provenance = 'automatic' and t.translated_at is distinct from o.updated_at))
		and private.may_edit(i.id)
		and (i.created_by = me or o.updated_by = me or private.is_maintainer(i.id))
	union all
	select 'message', m.id, site.lang, o.lang::text, coalesce(o.edited_at, m.created_at), jsonb_build_object('text', o.body)
	from public.messages m
	join public.message_texts o on o.message_id = m.id and o.provenance = 'original'
	cross join unnest(array['fr', 'en']) as site (lang)
	where m.author = me and m.status = 'published' and site.lang <> o.lang
		and not exists (select 1 from public.message_texts x where x.message_id = m.id and x.lang = site.lang)
	union all
	select 'direct', d.id, site.lang, d.lang::text, coalesce(d.edited_at, d.created_at), jsonb_build_object('text', d.body)
	from public.direct_messages d
	cross join unnest(array['fr', 'en']) as site (lang)
	where d.sender = me and me = auth.uid() and site.lang <> d.lang and not (d.translations ? site.lang)
	union all
	select 'space', private.space_target(c.id), t.lang::text, c.lang::text, c.created_at, jsonb_build_object('name', t.name)
	from public.communities c
	join public.community_texts t on t.community_id = c.id and t.is_pending
	where c.created_by = me and exists (select 1 from public.item_communities u where u.community_id = c.id)
	order by 5 desc
$$;

create or replace function private.save_translation(kind text, target uuid, lang text, source_at timestamp with time zone, fields jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
	run bigint;
	named text := btrim(left(btrim(fields ->> 'name'), 40));
begin
	if kind = 'message' then
		perform 1 from public.message_texts t join public.messages m on m.id = t.message_id
		where t.message_id = target and t.provenance = 'original' and m.author = auth.uid() for update of t;
	end if;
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
			already = fields ->> 'already', todo = fields ->> 'todo', goal = coalesce(fields ->> 'goal', ''),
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
		perform pg_advisory_xact_lock(hashtextextended('space/' || private.slugify(named), 0));
		update public.community_texts t set is_pending = false, name = case
			when private.slugify(named) = '' or named ~ '[,;#]' or private.slugify(named) = any (private.reserved_spaces())
				or exists (
					select 1 from public.community_texts x where x.community_id <> t.community_id
						and private.slugify(named) in (x.community_id, x.slug, private.slugify(x.name))
				) then t.name
			else named
		end
		where private.space_target(t.community_id) = save_translation.target and t.lang = save_translation.lang
			and t.is_pending;
		if not found then
			return false;
		end if;
	elsif kind = 'direct' then
		if coalesce(char_length(fields ->> 'text'), 0) not between 1 and 2000 then return false; end if;
		update public.direct_messages d set translations = d.translations ||
			jsonb_build_object(save_translation.lang, fields ->> 'text')
		where d.id = target and d.sender = auth.uid() and coalesce(d.edited_at, d.created_at) = source_at;
		if not found then return false; end if;
		-- Keep only quota accounting outside the private conversation.
		fields := null;
	elsif kind = 'message' then
		insert into public.message_texts (message_id, lang, provenance, body)
		values (save_translation.target, save_translation.lang, 'automatic', fields ->> 'text')
		on conflict do nothing;
	end if;
	update private.translation_runs set done_at = clock_timestamp(), result = fields where id = run;
	return true;
end
$$;

-- Who moves a request or a group build along: its team, or its author while it has no team.
create function private.leads(item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select private.is_maintainer(item) or (private.wrote_item(item) and not private.has_maintainer(item))
$$;

-- A group build starts from a request that at least two projects need.
-- The person who opens it looks after it, together with the author of the request.
create function private.open_build(item uuid, lang text, goal text) returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.require_account();
	page public.items;
	wanted text := btrim(regexp_replace(open_build.goal, '\s+', ' ', 'g'));
	written text;
begin
	select * into page from public.items i where i.id = open_build.item and i.status = 'published' for update;
	if page.id is null then perform private.refuse('error.item.unknown'); end if;
	if not page.is_missing or page.stage is not null then perform private.refuse('error.stage.changed'); end if;
	if page.outcome is not null then perform private.refuse('error.stage.closed'); end if;
	if not (private.leads(item) or private.is_moderator() or (not private.has_maintainer(item) and exists (
		select from public.links l where l.to_item = open_build.item and l.verb = 'needs' and private.is_maintainer(l.from_item)
	))) then
		perform private.refuse('error.stage.not_yours');
	end if;
	if not private.is_moderator() and (
		select count(distinct l.from_item) from public.links l where l.to_item = open_build.item and l.verb = 'needs'
	) < 2 then
		perform private.refuse('error.stage.projects');
	end if;
	if coalesce(char_length(wanted), 0) not between 1 and 200 then perform private.refuse('error.goal'); end if;

	if not private.has_maintainer(item) then
		insert into public.links (from_item, verb, to_item, author) values (item, 'maintained_by', private.my_page(), me);
		insert into private.team (page, person, role, visible)
		select page.id, p.id, 'maintainer', false from public.profiles p where p.id = page.created_by and p.id <> me
		on conflict do nothing;
		insert into public.links (from_item, verb, to_item, author)
		select page.id, 'maintained_by', p.item_id, me from public.profiles p where p.id = page.created_by and p.id <> me;
	end if;
	update public.items i set stage = 'build', updated_at = now() where i.id = page.id;
	update public.item_texts t set goal = wanted
	where t.item_id = page.id and t.lang = open_build.lang and t.provenance <> 'pending' returning t.lang into written;
	if written is null then
		update public.item_texts t set goal = wanted
		where t.item_id = page.id and t.provenance = 'original' returning t.lang into written;
	end if;
	-- One line in the history for both changes.
	delete from public.revisions r where r.id = (
		select max(x.id) from public.revisions x where x.item_id = page.id and x.author = me and x.kind = 'text_edited'
			and x.created_at = now()
	);
	insert into public.revisions (item_id, author, kind, lang, after)
	values (page.id, me, 'stage_changed', written, jsonb_build_object('stage', 'build', 'goal', wanted));
end
$$;

-- "request" undoes a group build opened by mistake, "closed" needs an outcome, "open" reopens the page.
create function private.move_stage(item uuid, target text, outcome text, address text) returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.require_account();
	page public.items;
begin
	select * into page from public.items i where i.id = move_stage.item and i.status = 'published' for update;
	if page.id is null then perform private.refuse('error.item.unknown'); end if;
	if not (private.leads(item) or private.is_moderator()) then perform private.refuse('error.stage.not_yours'); end if;
	if not (page.is_missing or page.stage is not null) then perform private.refuse('error.stage.changed'); end if;
	if target = 'request' and page.stage = 'build' and page.outcome is null then
		update public.items i set stage = null, updated_at = now() where i.id = page.id;
	elsif target = 'open' and page.outcome is not null then
		update public.items i set outcome = null, moved_url = null, updated_at = now() where i.id = page.id;
	elsif target = 'closed' and page.outcome is null then
		if move_stage.outcome is null or move_stage.outcome not in ('solved', 'moved', 'stopped') then
			perform private.refuse('error.stage.outcome');
		end if;
		if move_stage.outcome = 'moved' and (address is null or address !~ '^https://' or char_length(address) > 500) then
			perform private.refuse('error.url');
		end if;
		update public.items i set outcome = move_stage.outcome,
			moved_url = case when move_stage.outcome = 'moved' then address end, updated_at = now()
		where i.id = page.id;
	else
		perform private.refuse('error.stage.changed');
	end if;
	insert into public.revisions (item_id, author, kind, after, url) values (
		page.id, me, 'stage_changed',
		jsonb_strip_nulls(jsonb_build_object('stage', target, 'outcome', case when target = 'closed' then move_stage.outcome end)),
		case when target = 'closed' and move_stage.outcome = 'moved' then address end
	);
end
$$;

create function public.open_build(item uuid, lang text, goal text) returns void
language sql security invoker set search_path = '' as $$ select private.open_build(item, lang, goal) $$;
create function public.move_stage(item uuid, target text, outcome text, address text) returns void
language sql security invoker set search_path = '' as $$ select private.move_stage(item, target, outcome, address) $$;
revoke all on function private.leads(uuid), private.open_build(uuid, text, text), private.move_stage(uuid, text, text, text),
	public.open_build(uuid, text, text), public.move_stage(uuid, text, text, text) from public, anon, authenticated;
grant execute on function private.open_build(uuid, text, text), private.move_stage(uuid, text, text, text),
	public.open_build(uuid, text, text), public.move_stage(uuid, text, text, text) to authenticated;

-- News also follows the stages of what people discussed, or of what their projects need.
create or replace function public.my_news(max_results integer default 50) returns setof public.revisions
language sql stable security invoker set search_path = '' as $$
	with mine as (
		select m.item_id as id from public.item_maintainers m where m.profile_id = auth.uid()
		union select i.id from public.items i where i.created_by = auth.uid()
	), followed as (
		select m.item_id as id from public.messages m where m.author = auth.uid()
	), needed as (
		select l.to_item as id from public.links l where l.verb = 'needs' and l.from_item in (select id from mine)
	)
	select r.* from public.revisions r
	where auth.uid() is not null and r.author is distinct from auth.uid()
		and (
			(r.kind <> 'created' and (
				r.item_id in (select id from mine) or r.other_item in (select id from mine)
				or (r.kind in ('message_added', 'built', 'stage_changed') and r.item_id in (select id from followed))
				or (r.kind in ('built', 'stage_changed') and r.item_id in (select id from needed))
			))
			or (r.kind = 'created' and exists (
				select from public.item_communities c
				join public.community_members m on m.community_id = c.community_id
				where c.item_id = r.item_id and m.profile_id = auth.uid() and r.created_at > m.created_at
			))
		)
	order by r.id desc limit least(max_results, 200)
$$;
