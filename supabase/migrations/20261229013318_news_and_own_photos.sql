-- We Build Open: people delete their own pages, read what others did around them, and
-- may send a photo of their own.

-- Deleting ---------------------------------------------------------------------------

-- Whoever looks after a page may delete it. While nobody does, whoever added it may. A
-- page about a person only goes with the account.
create function private.may_delete(item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select auth.uid() is not null and exists (
		select 1 from public.items i where i.id = may_delete.item and i.type <> 'person' and (
			private.is_maintainer(i.id) or (i.created_by = auth.uid() and not private.has_maintainer(i.id))
		)
	)
$$;

-- Someone else counts on this request or this standard: it is no longer only mine.
create function private.is_counted_on(item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (
		select 1 from public.links l join public.items i on i.id = l.to_item
		where l.to_item = is_counted_on.item and (i.is_missing or i.type = 'standard')
			and not private.is_maintainer(l.from_item)
	)
$$;

drop policy "Maintainers delete" on public.items;
create policy "People delete their own pages" on public.items for delete to authenticated
	using ((private.may_delete(id) and not private.is_counted_on(id)) or (select private.is_moderator()));

create function public.delete_item(item uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
	delete from public.items i where i.id = delete_item.item;
	if not found then
		perform private.refuse(case when private.may_delete(item) then 'error.delete.needed' else 'error.edit.not_yours' end);
	end if;
end
$$;

-- News -------------------------------------------------------------------------------

alter table public.profiles add column news_seen_at timestamptz not null default now();

-- What others did around one's own pages, and where one wrote. Never one's own doing.
create function public.my_news(max_results integer default 50) returns setof public.revisions
language sql stable security invoker set search_path = '' as $$
	with mine as (
		select m.item_id as id from public.item_maintainers m where m.profile_id = auth.uid()
		union select i.id from public.items i where i.created_by = auth.uid()
	), followed as (
		select m.item_id as id from public.messages m where m.author = auth.uid()
	)
	select r.* from public.revisions r
	where auth.uid() is not null and r.author is distinct from auth.uid() and r.kind <> 'created'
		and (
			r.item_id in (select id from mine) or r.other_item in (select id from mine)
			or (r.kind in ('message_added', 'built') and r.item_id in (select id from followed))
		)
	order by r.id desc limit least(max_results, 200)
$$;

-- When someone last read their news is nobody else's business.
create function private.news_seen_at() returns timestamptz
language sql stable security definer set search_path = '' as $$
	select p.news_seen_at from public.profiles p where p.id = auth.uid()
$$;
create function public.unread_news() returns integer
language sql stable security invoker set search_path = '' as $$
	select count(*)::integer from public.my_news(100) r where r.created_at > private.news_seen_at()
$$;
create function private.read_news() returns void
language sql security definer set search_path = '' as $$
	update public.profiles set news_seen_at = now() where id = auth.uid()
$$;
create function public.read_news() returns void
language sql security invoker set search_path = '' as $$
	select private.read_news()
$$;

-- A photo of one's own ---------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1048576, array['image/webp']) on conflict (id) do nothing;
-- The site keeps one photo per person. A few more leave room for a former one that stayed.
create function private.has_room_for_photo() returns boolean
language sql stable security definer set search_path = '' as $$
	select count(*) < 10 from storage.objects o
	where o.bucket_id = 'avatars' and o.name like auth.uid() || '/%'
$$;
create policy "People add photos to their own folder" on storage.objects for insert to authenticated
	with check (
		bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
		and private.has_room_for_photo()
	);
create policy "People see the files of their own folder" on storage.objects for select to authenticated
	using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "People delete photos of their own folder" on storage.objects for delete to authenticated
	using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Either the photo of the GitHub account, or a file of the person: "account/file.webp".
alter table public.profiles
	drop constraint profiles_photo_check,
	add constraint profiles_photo_check check (
		photo ~ '^https://avatars\.githubusercontent\.com/u/[0-9]{1,12}$'
		or photo ~ ('^' || id || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$')
	),
	-- Changes with the file, so that browsers do not keep showing the former one. It says
	-- nothing of a GitHub account.
	add column photo_version text generated always as (substring(photo from '^[0-9a-f-]{36}/([0-9a-f]{8})')) stored;
grant select (photo_version) on public.profiles to anon, authenticated;

-- Shows a file the person just sent, or their GitHub photo again when there is none.
-- Returns the file it replaces, which is of no use to anyone.
create function private.set_photo(file text) returns text
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := auth.uid();
	former text;
begin
	if me is null then
		perform private.refuse('error.signed_out');
	end if;
	if file is not null and not exists (
		select 1 from storage.objects o where o.bucket_id = 'avatars' and o.name = me || '/' || file
	) then
		perform private.refuse('error.photo');
	end if;
	select p.photo into former from public.profiles p where p.id = me for update;
	update public.profiles p set
		photo = case when file is null
			then (select private.github_photo(u.raw_app_meta_data, u.raw_user_meta_data) from auth.users u where u.id = me)
			else me || '/' || file end,
		drawing = case when file is null then p.drawing end
	where p.id = me;
	return case when former like me || '/%' then former end;
end
$$;
create function public.set_photo(file text) returns text
language sql security invoker set search_path = '' as $$
	select private.set_photo(file)
$$;

-- Same list as RESERVED_SLUGS in app/lib/i18n/paths.ts.
create or replace function private.reserved_slugs() returns text[]
language sql immutable parallel safe set search_path = '' as $$
	select array[
		'demandes', 'requests', 'projets', 'projects', 'ressources', 'resources', 'standards',
		'personnes', 'people', 'espaces', 'spaces', 'ajouter', 'add', 'recherche', 'search',
		'modifications', 'changes', 'nouveautes', 'news', 'connexion', 'sign-in', 'a-propos', 'about',
		'historique', 'history', 'modifier', 'edit', 'manques', 'missing', 'gens', 'changements',
		'fr', 'en', 'actions', 'admin', 'api', 'assets', 'auth', 'demo', 'drawings', 'photos',
		'favicon.ico', 'index', 'new', 'nouveau', 'robots.txt', 'sitemap.xml'
	]
$$;

revoke all on function
	private.may_delete(uuid), private.is_counted_on(uuid), private.news_seen_at(), private.read_news(),
	private.set_photo(text), private.has_room_for_photo(), public.delete_item(uuid), public.my_news(integer), public.unread_news(),
	public.read_news(), public.set_photo(text)
	from public, anon, authenticated;
grant execute on function
	private.may_delete(uuid), private.is_counted_on(uuid), private.news_seen_at(), private.read_news(),
	private.set_photo(text), private.has_room_for_photo(), public.delete_item(uuid), public.my_news(integer), public.unread_news(),
	public.read_news(), public.set_photo(text)
	to authenticated;
