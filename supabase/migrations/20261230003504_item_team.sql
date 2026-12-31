-- The public graph still provides the access checks for every existing feature.
-- Only a first claim can be made via links. Later changes go through the team.
create policy "Only claim an unowned page for yourself" on public.links as restrictive
	for insert to authenticated with check (verb <> 'maintained_by' or
		(not private.has_maintainer(from_item) and to_item = (select private.my_page())));
create policy "Manage roles from the team" on public.links as restrictive
	for delete to authenticated using (verb <> 'maintained_by');

create table private.team (
	id uuid primary key default gen_random_uuid(),
	page uuid not null references public.items on delete cascade,
	person uuid references public.profiles on delete cascade,
	role text not null check (role in ('owner','maintainer','contributor')),
	visible boolean not null,
	network text check (network in ('email','github','x')),
	identifier text,
	recipient uuid references public.profiles on delete cascade,
	created_at timestamptz not null default now(),
	check ((person is not null and network is null and identifier is null)
		or (person is null and network is not null and identifier is not null and role <> 'owner')),
	unique (page, person), unique (page, network, identifier)
);
alter table private.team enable row level security;
revoke all on private.team from public, anon, authenticated;
create unique index one_owner on private.team(page) where role = 'owner';
create index team_by_person on private.team(person);
create index team_pending on private.team(network, identifier) where person is null;

insert into private.team(page,person,role,visible,created_at)
select item_id, profile_id,
	case when row_number() over(partition by item_id order by created_at,profile_id) = 1 then 'owner' else 'maintainer' end,
	true, created_at from public.item_maintainers;

create function private.first_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if not exists (select from private.team where page = new.item_id and person = new.profile_id and role <> 'contributor') then
		insert into private.team(page, person, role, visible) values (new.item_id, new.profile_id, 'owner', true)
		on conflict (page, person) do update set role = 'owner', visible = true;
	end if;
	return null;
end
$$;
create trigger first_owner after insert on public.item_maintainers for each row execute function private.first_owner();

-- Account deletion can leave a page without its owner. Keep an existing
-- manager in charge without changing their visibility. A new claimant must
-- never inherit outstanding invitations with access to the page.
create function private.owner_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if old.role='owner' and exists (select from public.items where id=old.page) then
		update private.team set role='owner' where id=(
			select id from private.team where page=old.page and role='maintainer' and person is not null
			order by created_at,id limit 1 for update
		);
		if not found then
			delete from private.team where page=old.page and person is null;
		end if;
	end if;
	return null;
end
$$;
revoke all on function private.owner_left() from public,anon,authenticated;
create trigger owner_left after delete on private.team for each row execute function private.owner_left();

-- A hidden manager keeps the same rights, without a public link in either
-- direction or a public record of being appointed.
create function private.shown_manager(work uuid, profile_page uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (select from private.team t join public.profiles p on p.id=t.person
		where t.page=work and p.item_id=profile_page and t.visible and t.role <> 'contributor')
$$;
create policy "Show public roles only" on public.links as restrictive for select to anon, authenticated
	using (verb <> 'maintained_by' or private.shown_manager(from_item,to_item));
create policy "Show public appointments only" on public.revisions as restrictive for select to anon, authenticated
	using (verb is distinct from 'maintained_by' or private.shown_manager(item_id,other_item));
create policy "Managers can still find their own pages" on public.item_maintainers as restrictive
	for select to anon, authenticated using (profile_id=(select auth.uid()) or
		private.shown_manager(item_id,(select p.item_id from public.profiles p where p.id=profile_id)));

-- Verification comes from Auth, never an editable name or profile URL.
create function private.verified(profile_page uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (select from public.profiles p join auth.users u on u.id=p.id
		join public.items i on i.id=p.item_id
		where p.item_id=profile_page and i.type='person' and i.status='published'
			and u.email_confirmed_at is not null and u.last_sign_in_at is not null
			and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
$$;
revoke all on function private.first_owner(),private.shown_manager(uuid,uuid),private.verified(uuid) from public;
grant execute on function private.shown_manager(uuid,uuid),private.verified(uuid) to anon, authenticated;

create or replace view public.item_cards with (security_invoker = true) as
select
	i.id, i.type, i.is_missing, i.url, i.license, i.created_by, i.created_at,
	(
		select coalesce(jsonb_agg(jsonb_build_object(
			'lang', t.lang, 'provenance', t.provenance, 'slug', t.slug, 'title', t.title,
			'summary', t.summary, 'body', t.body, 'already', t.already, 'todo', t.todo
		)), '[]'::jsonb)
		from public.item_texts t where t.item_id = i.id
	) as texts,
	array(
		select c.community_id from public.item_communities c where c.item_id = i.id order by c.community_id
	) as communities,
	(
		select count(distinct l.from_item) from public.links l join public.items p on p.id = l.from_item
		where l.to_item = i.id and l.verb = 'needs' and p.type = 'project'
	) as needed_by,
	(
		select count(distinct l.from_item) from public.links l join public.items p on p.id = l.from_item
		where l.to_item = i.id and l.verb = 'uses' and p.type = 'project'
	) as used_by,
	coalesce(c.visits,0) as visits, coalesce(c.likes,0) as likes,
	coalesce(c.thanks,0) as thanks, coalesce(c.wows,0) as wows,
	r.choice as my_reaction,
	private.has_maintainer(i.id) as managed, private.is_maintainer(i.id) as can_manage,
	case when i.type='person' then private.verified(i.id) else false end as verified
from public.items i
left join public.page_counts c on c.item_id=i.id
left join public.reactions r on r.item_id=i.id and r.profile_id=(select auth.uid());

-- Public rows contain only a public profile or a declared social handle.
-- An email invitation is indistinguishable whether or not the account exists.
create function private.page_team(work uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
	select coalesce(jsonb_agg(jsonb_build_object(
		'id',case when private.is_maintainer(work) then t.id else coalesce(p.item_id,t.id) end,'role',t.role,'visible',t.visible,'profile',p.item_id,
		'handle',case when t.network in ('x','github') then '@'||t.identifier end,
		'network',t.network
	) order by t.created_at,t.id),'[]'::jsonb)
	from private.team t join public.items i on i.id=t.page
	left join public.profiles p on p.id=t.person
	left join public.items profile on profile.id=p.item_id
	where t.page=work and i.status='published'
		and (private.is_maintainer(work) or (t.visible and (profile.status='published' or t.network in ('x','github'))))
$$;
create function public.page_team(work uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.page_team(work) $$;

create function private.change_team(work uuid, member uuid, operation text, network text, identifier text) returns void
language plpgsql security definer set search_path = '' as $$
declare
	addressed_to uuid;
	entry private.team;
	target text := lower(trim(identifier));
begin
	perform private.require_account();
	perform from public.items where id=work and status='published' and type not in ('person','organization','standard') for update;
	if not found or not private.is_maintainer(work) then perform private.refuse('error.edit.not_yours'); end if;
	if member is null then
		if operation is null or operation not in ('maintainer','contributor') or target is null or not coalesce(case network
			when 'email' then length(target)<=254 and target ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
			when 'github' then target ~ '^[a-z0-9]([a-z0-9-]{0,37}[a-z0-9])?$' and target not like '%--%'
			when 'x' then target ~ '^[a-z0-9_]{1,15}$' end,false)
		then perform private.refuse('error.team.identifier'); end if;
		if (select count(*) from private.team t where t.page=work and t.person is null)>=100 then
			perform private.refuse('error.team.limit');
		end if;
		-- A username can change hands. Pin a known identity privately. When
		-- there is no unique match, accepting can only create a credit.
		if network in ('github','x') then
			select case when count(distinct a.user_id)=1 then (array_agg(a.user_id))[1] end into addressed_to
			from auth.identities a
			where (a.provider=network or (network='x' and a.provider='twitter'))
				and lower(coalesce(a.identity_data->>'user_name',a.identity_data->>'preferred_username',a.identity_data->>'screen_name'))=target;
		end if;
		insert into private.team(page,role,visible,network,identifier,recipient)
			values (work,operation,operation='contributor',network,target,addressed_to)
			on conflict do nothing;
		if not found then perform private.refuse('error.team.duplicate'); end if;
		return;
	end if;
	select * into entry from private.team t where t.page=work and t.id=member for update;
	if not found then perform private.refuse('error.team.changed'); end if;
	if operation in ('show','hide') then
		update private.team set visible=operation='show' where id=member;
		return;
	end if;
	if (entry.person is null and operation='maintainer') or entry.role='owner' or operation is null or operation not in ('owner','maintainer','contributor','remove') then
		perform private.refuse('error.team.changed');
	end if;
	if operation='owner' then
		if not private.verified((select item_id from public.profiles where id=entry.person)) then
			perform private.refuse('error.team.unverified');
		end if;
		update private.team set role='maintainer', visible=false where page=work and role='owner';
	end if;
	if operation='remove' then
		delete from private.team where id=member;
	else
		update private.team set role=operation, visible=operation<>'maintainer' where id=member;
	end if;
	if entry.person is null then return; end if;
	if operation in ('contributor','remove') then
		delete from public.links where from_item=work and verb='maintained_by'
			and to_item=(select item_id from public.profiles where id=entry.person);
	elsif entry.role='contributor' then
		insert into public.links(from_item,verb,to_item,author)
			select work,'maintained_by',item_id,id from public.profiles where id=entry.person;
	end if;
end
$$;
create function public.change_team(work uuid, member uuid, operation text, network text, identifier text) returns void
language sql security invoker set search_path = '' as $$ select private.change_team(work,member,operation,network,identifier) $$;

-- Only the recipient can connect an invitation to their profile. The address
-- is discarded on acceptance, refusal or cancellation.
create function private.team_invitations() returns table(id uuid, page uuid, role text, visible boolean)
language sql stable security definer set search_path = '' as $$
	with mine as (
		select 'email' as source,lower(u.email) as handle from auth.users u where u.id=auth.uid()
		union
		select case when a.provider='twitter' then 'x' else a.provider end,
			lower(coalesce(a.identity_data->>'user_name',a.identity_data->>'preferred_username',a.identity_data->>'screen_name'))
		from auth.identities a where a.user_id=auth.uid() and a.provider in ('github','x','twitter')
	)
	select t.id,t.page,
		case when t.network<>'email' and t.recipient is null then 'contributor' else t.role end,
		t.visible from private.team t join mine on source=t.network and handle=t.identifier
	join public.items i on i.id=t.page and i.status='published'
	where t.person is null and (t.recipient is null or t.recipient=auth.uid()) and private.verified(private.my_page()) and private.has_maintainer(t.page)
$$;
create function public.team_invitations() returns table(id uuid,page uuid,role text,visible boolean)
language sql stable security invoker set search_path = '' as $$ select * from private.team_invitations() $$;
create or replace function public.unread_news() returns integer
language sql stable security invoker set search_path = '' as $$
	select (select count(*) from private.team_invitations())::integer +
		count(*)::integer from public.my_news(100) r where r.created_at > private.news_seen_at()
$$;

create function private.answer_team(invitation uuid, accept boolean, expected_role text, shown boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.require_account();
	work uuid;
begin
	select t.page into work from private.team_invitations() t where t.id=invitation;
	perform from public.items where id=work for update;
	if not exists (select from private.team_invitations() t where t.id=invitation and t.role=expected_role and t.visible=shown)
		then perform private.refuse('error.team.changed'); end if;
	if accept and not exists (select from private.team where page=work and person=me) then
		update private.team set person=me, role=expected_role, recipient=null, network=null, identifier=null where id=invitation;
		if expected_role='maintainer' then
			insert into public.links(from_item,verb,to_item,author) values (work,'maintained_by',private.my_page(),me);
		end if;
	else
		delete from private.team where id=invitation;
	end if;
end
$$;
create function public.answer_team(invitation uuid, accept boolean, expected_role text, shown boolean) returns void
language sql security invoker set search_path = '' as $$ select private.answer_team(invitation,accept,expected_role,shown) $$;

revoke all on function private.page_team(uuid),public.page_team(uuid) from public;
grant execute on function private.page_team(uuid),public.page_team(uuid) to anon,authenticated;
revoke all on function private.change_team(uuid,uuid,text,text,text),public.change_team(uuid,uuid,text,text,text),
	private.team_invitations(),public.team_invitations(),private.answer_team(uuid,boolean,text,boolean),public.answer_team(uuid,boolean,text,boolean)
	from public, anon, authenticated;
grant execute on function private.change_team(uuid,uuid,text,text,text),public.change_team(uuid,uuid,text,text,text),
	private.team_invitations(),public.team_invitations(),private.answer_team(uuid,boolean,text,boolean),public.answer_team(uuid,boolean,text,boolean)
	to authenticated;
