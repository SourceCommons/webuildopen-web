-- One drawing behind the title of a group build. The site cleans the file first, and only ever shows it as an image.
-- These checks refuse what would run or call another address, whoever sends it.
create table private.build_backdrops (
	item_id uuid primary key references public.items (id) on delete cascade,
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
alter table private.build_backdrops enable row level security;
revoke all on private.build_backdrops from public, anon, authenticated;
grant select on private.build_backdrops to anon, authenticated;
create policy "Anyone who sees a group build sees its drawing" on private.build_backdrops
	for select to anon, authenticated using (exists (select from public.items i where i.id = item_id));

-- The version names the image, so a new drawing gets a new address.
create function public.build_backdrop_version(build uuid) returns uuid
language sql stable security invoker set search_path = '' as $$
	select b.version from private.build_backdrops b where b.item_id = build
$$;
create function public.build_backdrop(build uuid, requested uuid) returns text
language sql stable security invoker set search_path = '' as $$
	select b.picture from private.build_backdrops b where b.item_id = build and b.version = requested
$$;

-- The whole team of the group build can change it. A stale form cannot replace or remove a drawing added in the meantime.
create function private.set_build_backdrop(build uuid, previous uuid, picture text) returns void
language plpgsql security definer set search_path = '' as $$
begin
	perform private.require_account();
	perform from public.items i where i.id = build and i.status = 'published' and i.type = 'build' for update;
	if not found or not private.works_on(build) then perform private.refuse('error.edit.not_yours'); end if;
	if picture is null then
		delete from private.build_backdrops b where b.item_id = build and b.version = previous;
	elsif previous is null then
		insert into private.build_backdrops (item_id, picture) values (build, set_build_backdrop.picture)
		on conflict (item_id) do nothing;
	else
		update private.build_backdrops b set picture = set_build_backdrop.picture, version = gen_random_uuid()
		where b.item_id = build and b.version = previous;
	end if;
	if not found then perform private.refuse('error.image.changed'); end if;
exception when check_violation then
	perform private.refuse('error.backdrop');
end
$$;
create function public.set_build_backdrop(build uuid, previous uuid, picture text) returns void
language sql security invoker set search_path = '' as $$ select private.set_build_backdrop(build, previous, picture) $$;

revoke all on function public.build_backdrop_version(uuid), public.build_backdrop(uuid, uuid),
	private.set_build_backdrop(uuid, uuid, text), public.set_build_backdrop(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.build_backdrop_version(uuid), public.build_backdrop(uuid, uuid) to anon, authenticated;
grant execute on function private.set_build_backdrop(uuid, uuid, text), public.set_build_backdrop(uuid, uuid, text) to authenticated;

-- A group build that came from a community keeps the drawing of that community.
insert into private.build_backdrops (item_id, picture)
select distinct on (i.id) i.id, b.picture
from public.items i join public.item_communities c on c.item_id = i.id
join private.space_backdrops b on b.community_id = c.community_id
where i.type = 'build' order by i.id, b.community_id;

-- Invite someone who already has an account here, by the name of their page.
alter table private.team drop constraint team_network_check,
	add constraint team_network_check check (network in ('email', 'github', 'x', 'site'));

alter function private.change_member(uuid, uuid, text, text, text) rename to change_member_elsewhere;
create function private.change_member(work uuid, member uuid, operation text, network text, identifier text) returns void
language plpgsql security definer set search_path = '' as $$
declare
	invited uuid;
begin
	if member is not null or network is distinct from 'site' then
		perform private.change_member_elsewhere(work, member, operation, network, identifier);
		return;
	end if;
	perform private.require_account();
	perform from public.items i where i.id = work and i.status = 'published' and i.type not in ('person', 'organization', 'standard') for update;
	if not found or not private.may_manage(work) then perform private.refuse('error.edit.not_yours'); end if;
	select p.id into invited from public.profiles p join public.items i on i.id = p.item_id
	where i.id::text = change_member.identifier and i.type = 'person' and i.status = 'published';
	if invited is null or operation is null or operation not in ('maintainer', 'contributor') then
		perform private.refuse('error.team.unknown');
	end if;
	if exists (select from private.team t where t.page = work and t.person = invited) then
		perform private.refuse('error.team.member');
	end if;
	if (select count(*) from private.team t where t.page = work and t.person is null) >= 100 then
		perform private.refuse('error.team.limit');
	end if;
	insert into private.team (page, role, visible, network, identifier, recipient)
		values (work, operation, operation = 'contributor', network, change_member.identifier, invited)
		on conflict do nothing;
	if not found then perform private.refuse('error.team.duplicate'); end if;
end
$$;
revoke all on function private.change_member(uuid, uuid, text, text, text) from public, anon, authenticated;

create or replace function private.team_invitations() returns table(id uuid, page uuid, role text, visible boolean)
language sql stable security definer set search_path = '' as $$
	with mine as (
		select 'email' as source, lower(u.email) as handle from auth.users u where u.id=auth.uid()
		union
		select 'site', private.my_page()::text
		union
		select case when a.provider='twitter' then 'x' else a.provider end,
			lower(coalesce(a.identity_data->>'user_name',a.identity_data->>'preferred_username',a.identity_data->>'screen_name'))
		from auth.identities a where a.user_id=auth.uid() and a.provider in ('github','x','twitter')
	)
	select t.id,t.page,
		case when t.role='maintainer' and t.network<>'email' and t.recipient is null then 'contributor' else t.role end,
		t.visible from private.team t join mine on source=t.network and handle=t.identifier
	join public.items i on i.id=t.page and i.status='published'
	where t.person is null and (t.recipient is null or t.recipient=auth.uid()) and private.verified(private.my_page()) and private.has_maintainer(t.page)
		and (t.role<>'owner' or not exists (
			select from auth.identities a where a.user_id<>auth.uid()
				and (a.provider=t.network or (t.network='x' and a.provider='twitter'))
				and lower(coalesce(a.identity_data->>'user_name',a.identity_data->>'preferred_username',a.identity_data->>'screen_name'))=t.identifier
		))
$$;

-- Until they accept, only the people who manage the page see whom they invited from here.
create or replace function private.page_team(work uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
	select coalesce(jsonb_agg(jsonb_build_object(
		'id',case when private.may_manage(work) then t.id else coalesce(p.item_id,t.id) end,'role',t.role,'visible',t.visible,'profile',p.item_id,
		'handle',case when t.network in ('x','github') then '@'||t.identifier
			when t.network='site' then (select '@'||n.title from public.item_texts n where n.item_id=t.identifier::uuid order by n.lang limit 1) end,
		'network',t.network
	) order by t.created_at,t.id),'[]'::jsonb)
	from private.team t join public.items i on i.id=t.page
	left join public.profiles p on p.id=t.person
	left join public.items profile on profile.id=p.item_id
	where t.page=work and i.status='published'
		and (private.may_manage(work) or (t.visible and (profile.status='published' or t.network in ('x','github'))))
$$;

-- The names to suggest after an @ in an invitation.
create function public.people_suggestions(query text)
returns table(item_id uuid) language sql stable security invoker set search_path = '' as $$
	with needle as (select private.fold(left(trim(query), 100)) as q)
	select t.item_id
	from public.item_texts t join public.items i on i.id = t.item_id cross join needle
	where i.status = 'published' and i.type = 'person' and t.provenance <> 'pending' and strpos(private.fold(t.title), q) > 0
	group by t.item_id, i.created_at
	order by min(case when private.fold(t.title) = q then 0
		when starts_with(private.fold(t.title), q) then 1 else 2 end), i.created_at desc, t.item_id
	limit 8
$$;
revoke all on function public.people_suggestions(text) from public;
grant execute on function public.people_suggestions(text) to anon, authenticated;
