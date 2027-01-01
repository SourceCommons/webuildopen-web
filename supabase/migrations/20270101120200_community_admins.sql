-- The person who started a community, the members they name and the superadmins take care of it.
-- The role goes with the membership: leaving the community ends it.
alter table public.community_members add column is_admin boolean not null default false;

create function private.may_manage_space(space text) returns boolean
language sql stable security definer set search_path = '' as $$
	select private.is_superadmin()
		or exists (select from public.communities c where c.id = space and c.created_by = private.active_profile())
		or exists (select from public.community_members m
			where m.community_id = space and m.profile_id = private.active_profile() and m.is_admin)
$$;
-- Only the person who started the community and the superadmins choose who helps.
create function private.may_name_admins(space text) returns boolean
language sql stable security definer set search_path = '' as $$
	select private.is_superadmin()
		or exists (select from public.communities c where c.id = space and c.created_by = private.active_profile())
$$;
revoke all on function private.may_manage_space(text), private.may_name_admins(text) from public;
grant execute on function private.may_manage_space(text), private.may_name_admins(text) to anon, authenticated;

-- One drawing behind the name of a community. The site cleans the file first, and only ever shows it as an image.
-- These checks refuse what would run or call another address, whoever sends it.
create table private.space_backdrops (
	community_id text primary key references public.communities (id) on delete cascade,
	version uuid not null default gen_random_uuid(),
	picture text not null check (
		octet_length(picture) between 20 and 500000
		and picture ~ '^<svg[[:space:]>]'
		and picture !~* '<(!|[?]|script|foreignobject|iframe|object|embed|image|a[[:space:]>]|audio|video|animate|set[[:space:]])'
		and picture !~* '[[:space:]"''/]on[a-z]+[[:space:]]*='
		and picture !~* '(href|src)[[:space:]]*=[[:space:]]*["''][[:space:]]*[^#"''[:space:]]'
		and picture !~* 'url[(][[:space:]]*["'']?[[:space:]]*[^#"''[:space:]]'
		and picture !~* '@import|javascript:|expression[(]'
	)
);
alter table private.space_backdrops enable row level security;
revoke all on private.space_backdrops from public, anon, authenticated;
grant select on private.space_backdrops to anon, authenticated;
create policy "Anyone sees the background of a community" on private.space_backdrops for select to anon, authenticated using (true);

create function public.space_backdrop(space text, requested uuid) returns text
language sql stable security invoker set search_path = '' as $$
	select b.picture from private.space_backdrops b where b.community_id = space and b.version = requested
$$;

-- A stale form cannot replace or remove a drawing added in the meantime.
create function private.set_space_backdrop(space text, previous uuid, picture text) returns void
language plpgsql security definer set search_path = '' as $$
begin
	if not private.may_manage_space(space) then perform private.refuse('error.space.manage'); end if;
	if picture is null then
		delete from private.space_backdrops b where b.community_id = space and b.version = previous;
	elsif previous is null then
		insert into private.space_backdrops (community_id, picture) values (space, set_space_backdrop.picture)
		on conflict (community_id) do nothing;
	else
		update private.space_backdrops b set picture = set_space_backdrop.picture, version = gen_random_uuid()
		where b.community_id = space and b.version = previous;
	end if;
	if not found then perform private.refuse('error.image.changed'); end if;
exception when check_violation then
	perform private.refuse('error.backdrop');
end
$$;

-- The sentence under the name, in both languages. An empty one disappears.
create function private.describe_space(space text, fr text, en text) returns void
language plpgsql security definer set search_path = '' as $$
begin
	if not private.may_manage_space(space) then perform private.refuse('error.space.manage'); end if;
	if greatest(char_length(btrim(fr)), char_length(btrim(en))) > 200 then perform private.refuse('error.space.summary'); end if;
	update public.community_texts t set summary = nullif(btrim(case t.lang when 'fr' then fr else en end), '')
	where t.community_id = space;
end
$$;

-- Everyone can step down.
create function private.name_space_admin(space text, member uuid, named boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.active_profile();
begin
	if me is null or not (private.may_name_admins(space) or (member = me and not named)) then
		perform private.refuse('error.space.manage');
	end if;
	update public.community_members m set is_admin = named where m.community_id = space and m.profile_id = member;
	if not found then perform private.refuse('error.space.member'); end if;
end
$$;

-- The page stays online, with its other communities. Its team can add it back.
create function private.leave_out(space text, item uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
	if not private.may_manage_space(space) then perform private.refuse('error.space.manage'); end if;
	delete from public.item_communities u where u.community_id = space and u.item_id = leave_out.item;
	if not found then perform private.refuse('error.item.unknown'); end if;
end
$$;

create function public.set_space_backdrop(space text, previous uuid, picture text) returns void
language sql security invoker set search_path = '' as $$ select private.set_space_backdrop(space, previous, picture) $$;
create function public.describe_space(space text, fr text, en text) returns void
language sql security invoker set search_path = '' as $$ select private.describe_space(space, fr, en) $$;
create function public.name_space_admin(space text, member uuid, named boolean) returns void
language sql security invoker set search_path = '' as $$ select private.name_space_admin(space, member, named) $$;
create function public.leave_out(space text, item uuid) returns void
language sql security invoker set search_path = '' as $$ select private.leave_out(space, item) $$;

revoke all on function public.space_backdrop(text, uuid),
	private.set_space_backdrop(text, uuid, text), public.set_space_backdrop(text, uuid, text),
	private.describe_space(text, text, text), public.describe_space(text, text, text),
	private.name_space_admin(text, uuid, boolean), public.name_space_admin(text, uuid, boolean),
	private.leave_out(text, uuid), public.leave_out(text, uuid) from public, anon, authenticated;
grant execute on function public.space_backdrop(text, uuid) to anon, authenticated;
grant execute on function private.set_space_backdrop(text, uuid, text), public.set_space_backdrop(text, uuid, text),
	private.describe_space(text, text, text), public.describe_space(text, text, text),
	private.name_space_admin(text, uuid, boolean), public.name_space_admin(text, uuid, boolean),
	private.leave_out(text, uuid), public.leave_out(text, uuid) to authenticated;

-- "efforts" counts what people ask for or build together. Without any, the community is still a plain topic.
create or replace view public.space_cards with (security_invoker = true) as
select
	c.id, used.uses,
	(
		select coalesce(jsonb_agg(jsonb_build_object('lang', t.lang, 'slug', t.slug, 'name', t.name, 'summary', t.summary)), '[]'::jsonb)
		from public.community_texts t where t.community_id = c.id
	) as texts,
	(select count(*) from public.community_members m where m.community_id = c.id) as members,
	private.can_delete_space(c.id) as can_delete,
	used.efforts,
	private.may_manage_space(c.id) as can_manage,
	private.may_name_admins(c.id) as can_name,
	(select b.version from private.space_backdrops b where b.community_id = c.id) as backdrop
from public.communities c
cross join lateral (
	select count(*) as uses, count(*) filter (where i.is_missing or i.stage is not null) as efforts
	from public.item_communities u join public.items i on i.id = u.item_id where u.community_id = c.id
) used
where used.uses > 0 or private.can_delete_space(c.id);
