-- We Build Open: who may read and write what.
-- Everything is closed first, then opened one right at a time.

grant usage on schema private, extensions to anon, authenticated;

-- Questions the rules ask ----------------------------------------------------
-- These read tables on behalf of the rules, so they run with the rights of
-- their owner. They only answer about the person asking.

create function private.is_moderator() returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (select 1 from public.moderators where profile_id = auth.uid())
$$;

create function private.is_maintainer(item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (
		select 1 from public.item_maintainers where item_id = item and profile_id = auth.uid()
	)
$$;

create function private.has_maintainer(item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (select 1 from public.links where from_item = item and verb = 'maintained_by')
$$;

create function private.my_page() returns uuid
language sql stable security definer set search_path = '' as $$
	select item_id from public.profiles where id = auth.uid()
$$;

create function private.wrote_item(item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (select 1 from public.items where id = item and created_by = auth.uid())
$$;

create function private.wrote_message(message uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (select 1 from public.messages where id = message and author = auth.uid())
$$;

-- Refusals the site knows how to explain: the message is a key of its texts.
create function private.refuse(reason text) returns void
language plpgsql set search_path = '' as $$
begin
	raise exception using errcode = 'P0001', message = reason;
end
$$;

-- Items ----------------------------------------------------------------------

create function private.guard_item() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if new.status <> old.status and auth.uid() is not null and not private.is_moderator() then
		perform private.refuse('error.edit.not_yours');
	end if;
	if new.is_missing and not old.is_missing then
		perform private.refuse('error.built.already');
	end if;
	if new.type <> old.type and new.is_missing = old.is_missing then
		perform private.refuse('error.type');
	end if;
	if old.is_missing and not new.is_missing and new.url is null then
		perform private.refuse('error.url');
	end if;
	new.updated_at := now();
	return new;
end
$$;
create trigger guard_item before update of type, is_missing, url, license, status on public.items
	for each row execute function private.guard_item();

create function private.record_item() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if tg_op = 'INSERT' then
		insert into public.revisions (item_id, author, kind) values (new.id, new.created_by, 'created');
	elsif old.is_missing and not new.is_missing then
		insert into public.revisions (item_id, author, kind, url) values (new.id, auth.uid(), 'built', new.url);
	elsif new.url is distinct from old.url or new.license is distinct from old.license then
		insert into public.revisions (item_id, author, kind, url)
		values (new.id, auth.uid(), 'address_edited', new.url);
	end if;
	return null;
end
$$;
create trigger record_item after insert or update on public.items
	for each row execute function private.record_item();

-- Texts and addresses --------------------------------------------------------

-- A free address for a title: "-2", "-3"… when it is reserved or taken.
create function private.free_slug(wanted_lang text, title text, item uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
	base text := private.slugify(title);
	candidate text := base;
	suffix integer := 1;
begin
	if base = '' then
		perform private.refuse('error.title.unreadable');
	end if;
	-- Two people may pick the same name at the same moment.
	perform pg_advisory_xact_lock(hashtextextended(wanted_lang || '/' || base, 0));
	while candidate = any (private.reserved_slugs())
		or exists (
			select 1 from public.item_texts t
			where t.lang = wanted_lang and t.slug = candidate and t.item_id <> item
		)
		or exists (
			select 1 from public.slug_redirects r
			where r.lang = wanted_lang and r.slug = candidate and r.item_id <> item
		)
	loop
		suffix := suffix + 1;
		candidate := base || '-' || suffix;
	end loop;
	return candidate;
end
$$;

-- The address always comes from the title: nobody can choose it.
create function private.prepare_text() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	name text := new.title;
begin
	if tg_op = 'UPDATE' then
		if new.item_id <> old.item_id or new.lang <> old.lang then
			perform private.refuse('error.item.unknown');
		end if;
		if auth.uid() is not null then
			new.provenance := case when old.provenance = 'original' then 'original' else 'reviewed' end;
		end if;
		new.slug := old.slug;
	end if;
	new.updated_by := coalesce(auth.uid(), new.updated_by);
	new.updated_at := now();
	if new.lang not in ('fr', 'en') then
		new.slug := null;
		return new;
	end if;
	if new.provenance = 'pending' then
		select t.title into name from public.item_texts t
		where t.item_id = new.item_id and t.provenance = 'original';
	end if;
	if tg_op = 'INSERT' or new.title <> old.title then
		new.slug := private.free_slug(new.lang, name, new.item_id);
	end if;
	return new;
end
$$;
-- Named columns: losing its author, when an account is deleted, is not an edit.
create trigger prepare_text before insert or update of item_id, lang, title, summary, body, already, todo
	on public.item_texts
	for each row execute function private.prepare_text();

create function private.record_text() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	old_fields jsonb;
	new_fields jsonb := jsonb_build_object(
		'title', new.title, 'summary', new.summary, 'body', new.body, 'already', new.already, 'todo', new.todo
	);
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

	old_fields := jsonb_build_object(
		'title', old.title, 'summary', old.summary, 'body', old.body, 'already', old.already, 'todo', old.todo
	);
	if new.slug is distinct from old.slug then
		delete from public.slug_redirects where lang = new.lang and slug = new.slug;
		insert into public.slug_redirects (lang, slug, item_id) values (old.lang, old.slug, old.item_id)
		on conflict (lang, slug) do update set item_id = excluded.item_id;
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
create trigger record_text after insert or update of title, summary, body, already, todo on public.item_texts
	for each row execute function private.record_text();

-- Links ----------------------------------------------------------------------

-- The same rules as app/lib/domain/links.ts.
create function private.guard_link() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	here public.items;
	there public.items;
	works constant text[] := array['project', 'code', 'data', 'api', 'model'];
	people constant text[] := array['person', 'organization'];
	allowed boolean;
begin
	if tg_op = 'UPDATE' and (new.from_item <> old.from_item or new.to_item <> old.to_item) then
		perform private.refuse('error.link.types');
	end if;
	if new.from_item = new.to_item then
		perform private.refuse('error.link.self');
	end if;
	select * into here from public.items where id = new.from_item and status = 'published';
	select * into there from public.items where id = new.to_item and status = 'published';
	if here.id is null or there.id is null then
		perform private.refuse('error.item.unknown');
	end if;
	allowed := case new.verb
		when 'needs' then here.type = 'project' and not here.is_missing and there.is_missing
		when 'follows' then here.type = any (works) and there.type = 'standard'
		when 'maintained_by' then here.type <> all (people) and there.type = any (people)
		when 'uses' then here.type = any (works) and not here.is_missing
			and there.type = any (works) and not there.is_missing
		when 'derived_from' then not there.is_missing and (
			(here.type = any (works) and there.type = any (works))
			or (here.type = 'standard' and there.type = 'standard')
		)
		when 'part_of' then (here.type = any (works) and there.type = any (works))
			or (here.type = 'standard' and there.type = 'standard')
			or (here.type = 'person' and there.type = 'organization')
	end;
	if not allowed then
		perform private.refuse(case new.verb
			when 'needs' then 'error.link.needs'
			when 'follows' then 'error.link.follows'
			when 'maintained_by' then 'error.link.maintained_by'
			else 'error.link.types'
		end);
	end if;
	new.created_at := now();
	return new;
end
$$;
create trigger guard_link before insert or update of from_item, verb, to_item on public.links
	for each row execute function private.guard_link();

create function private.record_link() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if tg_op = 'DELETE' then
		if old.verb = 'maintained_by' then
			delete from public.item_maintainers m using public.profiles p
			where m.item_id = old.from_item and m.profile_id = p.id and p.item_id = old.to_item;
		end if;
		return null;
	end if;
	insert into public.revisions (item_id, author, kind, verb, other_item, origin)
	values (
		new.from_item, new.author, case when tg_op = 'INSERT' then 'linked' else 'use_confirmed' end,
		new.verb, new.to_item, new.origin
	);
	if new.verb = 'maintained_by' then
		insert into public.item_maintainers (item_id, profile_id)
		select new.from_item, p.id from public.profiles p where p.item_id = new.to_item
		on conflict do nothing;
	end if;
	return null;
end
$$;
create trigger record_link after insert or update of verb or delete on public.links
	for each row execute function private.record_link();

-- Messages -------------------------------------------------------------------

create function private.record_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	insert into public.revisions (item_id, author, kind) values (new.item_id, new.author, 'message_added');
	return null;
end
$$;
create trigger record_message after insert on public.messages
	for each row execute function private.record_message();

-- Bursts ---------------------------------------------------------------------

-- Usage: slow_down(column that holds the author, most rows per minute).
create function private.slow_down() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	recent integer;
begin
	if auth.uid() is null then
		return new;
	end if;
	execute format(
		'select count(*) from %I.%I where %I = $1 and created_at > now() - interval ''1 minute''',
		tg_table_schema, tg_table_name, tg_argv[0]
	) into recent using auth.uid();
	if recent >= tg_argv[1]::integer then
		perform private.refuse('error.too_fast');
	end if;
	return new;
end
$$;
create trigger slow_down before insert on public.items
	for each row execute function private.slow_down('created_by', '10');
create trigger slow_down before insert on public.links
	for each row execute function private.slow_down('author', '30');
create trigger slow_down before insert on public.messages
	for each row execute function private.slow_down('author', '10');
create trigger slow_down before insert on public.reports
	for each row execute function private.slow_down('reporter', '10');
-- Covers edits too, since each one leaves a revision.
create trigger slow_down before insert on public.revisions
	for each row execute function private.slow_down('author', '60');

-- New accounts ---------------------------------------------------------------

-- Creates the profile and the public page of a new person. Neither the email
-- nor the full name given by Google is ever published: the page takes the
-- GitHub name, already public, or a neutral one that the person can change.
create function private.welcome() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	neutral constant text := 'Person ' || left(new.id::text, 4);
	name text := neutral;
	page uuid := gen_random_uuid();
begin
	if new.raw_app_meta_data ->> 'provider' = 'github' then
		name := left(btrim(coalesce(new.raw_user_meta_data ->> 'user_name', '')), 80);
	end if;
	if name ~ '@' or private.slugify(name) = '' then
		name := neutral;
	end if;
	insert into public.profiles (id, display_name) values (new.id, name);
	insert into public.items (id, type, created_by) values (page, 'person', new.id);
	insert into public.item_texts (item_id, lang, provenance, title, updated_by)
	values (page, 'en', 'original', name, new.id);
	-- A name is the same in every language.
	update public.item_texts set title = name, provenance = 'reviewed' where item_id = page and lang = 'fr';
	delete from public.revisions where item_id = page and kind = 'text_edited';
	update public.profiles set item_id = page where id = new.id;
	return null;
end
$$;
create trigger welcome after insert on auth.users
	for each row execute function private.welcome();

-- Someone who deletes their account takes their public page away. What they
-- wrote elsewhere stays, without their name.
create function private.farewell() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	delete from public.items where id = old.item_id and type = 'person';
	return null;
end
$$;
create trigger farewell after delete on public.profiles
	for each row execute function private.farewell();

-- Row level security: on every table, without exception ----------------------

alter table public.profiles enable row level security;
alter table public.moderators enable row level security;
alter table public.items enable row level security;
alter table public.item_texts enable row level security;
alter table public.slug_redirects enable row level security;
alter table public.item_maintainers enable row level security;
alter table public.links enable row level security;
alter table public.communities enable row level security;
alter table public.community_texts enable row level security;
alter table public.item_communities enable row level security;
alter table public.messages enable row level security;
alter table public.message_texts enable row level security;
alter table public.reports enable row level security;
alter table public.revisions enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public;
alter default privileges in schema public revoke execute on functions from public;

grant execute on function
	private.is_moderator(), private.is_maintainer(uuid), private.has_maintainer(uuid), private.my_page(),
	private.wrote_item(uuid), private.wrote_message(uuid), private.refuse(text),
	private.fold(text), private.slugify(text), private.url_key(text), private.text_config(text)
	to anon, authenticated;

-- Reading: whatever is published.

grant select on
	public.profiles, public.items, public.item_texts, public.slug_redirects, public.item_maintainers,
	public.links, public.communities, public.community_texts, public.item_communities,
	public.messages, public.message_texts, public.revisions
	to anon, authenticated;
grant select on public.reports, public.moderators to authenticated;

create policy "Anyone reads profiles" on public.profiles for select to anon, authenticated using (true);
create policy "Moderators see who moderates, others only see themselves" on public.moderators
	for select to authenticated
	using (profile_id = (select auth.uid()) or (select private.is_moderator()));
create policy "Anyone reads published items" on public.items for select to anon, authenticated
	using (status = 'published' or (select private.is_moderator()) or private.is_maintainer(id));
create policy "Anyone reads the texts of visible items" on public.item_texts
	for select to anon, authenticated
	using (exists (select 1 from public.items i where i.id = item_id));
create policy "Anyone reads the redirects of visible items" on public.slug_redirects
	for select to anon, authenticated
	using (exists (select 1 from public.items i where i.id = item_id));
create policy "Anyone reads who maintains visible items" on public.item_maintainers
	for select to anon, authenticated
	using (exists (select 1 from public.items i where i.id = item_id));
create policy "Anyone reads links between visible items" on public.links
	for select to anon, authenticated
	using (
		exists (select 1 from public.items i where i.id = from_item)
		and exists (select 1 from public.items i where i.id = to_item)
	);
create policy "Anyone reads communities" on public.communities for select to anon, authenticated using (true);
create policy "Anyone reads community names" on public.community_texts
	for select to anon, authenticated using (true);
create policy "Anyone reads the communities of visible items" on public.item_communities
	for select to anon, authenticated
	using (exists (select 1 from public.items i where i.id = item_id));
create policy "Anyone reads published messages" on public.messages for select to anon, authenticated
	using (
		(status = 'published' or (select private.is_moderator()))
		and exists (select 1 from public.items i where i.id = item_id)
	);
create policy "Anyone reads the texts of visible messages" on public.message_texts
	for select to anon, authenticated
	using (exists (select 1 from public.messages m where m.id = message_id));
create policy "Anyone reads the history of visible items" on public.revisions
	for select to anon, authenticated
	using (
		exists (select 1 from public.items i where i.id = item_id)
		and (other_item is null or exists (select 1 from public.items i where i.id = other_item))
	);
create policy "Reports are read by their author and by moderators" on public.reports
	for select to authenticated
	using (reporter = (select auth.uid()) or (select private.is_moderator()));

-- Writing: signed-in people only, each under their own name. Only the listed
-- columns can be sent; addresses, dates and history are out of reach.

grant update (lang) on public.profiles to authenticated;
create policy "People change their own profile" on public.profiles for update to authenticated
	using (id = (select auth.uid())) with check (id = (select auth.uid()));

grant insert (id, type, is_missing, url, license, created_by) on public.items to authenticated;
grant update (type, is_missing, url, license, status) on public.items to authenticated;
grant delete on public.items to authenticated;
create policy "Signed-in people add items under their own name" on public.items
	for insert to authenticated
	-- Pages of people are only created with their account.
	with check (created_by = (select auth.uid()) and type <> 'person' and status = 'published');
create policy "Maintainers change the address" on public.items for update to authenticated
	using (private.is_maintainer(id) or (select private.is_moderator()))
	with check (private.is_maintainer(id) or (select private.is_moderator()));
create policy "Maintainers delete" on public.items for delete to authenticated
	using (private.is_maintainer(id) or (select private.is_moderator()));

grant insert (item_id, lang, provenance, title, summary, body, already, todo) on public.item_texts to authenticated;
grant update (title, summary, body, already, todo) on public.item_texts to authenticated;
create policy "Authors write the original text" on public.item_texts for insert to authenticated
	with check (provenance = 'original' and private.wrote_item(item_id));
create policy "Any signed-in person improves a text" on public.item_texts for update to authenticated
	using (exists (select 1 from public.items i where i.id = item_id))
	with check (updated_by = (select auth.uid()));

grant insert (from_item, verb, to_item, origin, author) on public.links to authenticated;
grant update (verb, origin, author) on public.links to authenticated;
grant delete on public.links to authenticated;
create policy "Signed-in people link under their own name" on public.links for insert to authenticated
	with check (
		author = (select auth.uid()) and origin = 'declared'
		and case
			when verb in ('uses', 'needs') then private.is_maintainer(from_item)
			when verb = 'maintained_by' then private.is_maintainer(from_item)
				or (not private.has_maintainer(from_item) and to_item = (select private.my_page()))
			else true
		end
	);
create policy "Maintainers confirm that a built piece is used" on public.links for update to authenticated
	using (verb = 'needs' and private.is_maintainer(from_item))
	with check (verb = 'uses' and origin = 'confirmed' and author = (select auth.uid()));
create policy "Authors and maintainers remove links" on public.links for delete to authenticated
	using (
		(author = (select auth.uid()) and verb <> 'maintained_by')
		or private.is_maintainer(from_item) or (select private.is_moderator())
	);

grant insert, delete on public.item_communities to authenticated;
create policy "Authors and maintainers choose communities" on public.item_communities
	for insert to authenticated
	with check (private.wrote_item(item_id) or private.is_maintainer(item_id));
create policy "Maintainers leave communities" on public.item_communities for delete to authenticated
	using (private.is_maintainer(item_id) or (select private.is_moderator()));

grant insert (id, item_id, author) on public.messages to authenticated;
grant update (status) on public.messages to authenticated;
grant delete on public.messages to authenticated;
create policy "Signed-in people write under their own name" on public.messages for insert to authenticated
	with check (
		author = (select auth.uid()) and status = 'published'
		and exists (select 1 from public.items i where i.id = item_id)
	);
create policy "Moderators hide messages" on public.messages for update to authenticated
	using ((select private.is_moderator())) with check ((select private.is_moderator()));
create policy "People delete their own messages" on public.messages for delete to authenticated
	using (author = (select auth.uid()) or (select private.is_moderator()));

grant insert (message_id, lang, provenance, body) on public.message_texts to authenticated;
create policy "Authors write the original message" on public.message_texts for insert to authenticated
	with check (provenance = 'original' and private.wrote_message(message_id));

grant insert (message_id, reporter, reason) on public.reports to authenticated;
create policy "Signed-in people report under their own name" on public.reports for insert to authenticated
	with check (
		reporter = (select auth.uid())
		and exists (select 1 from public.messages m where m.id = message_id)
	);
