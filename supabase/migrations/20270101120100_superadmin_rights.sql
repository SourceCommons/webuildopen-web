-- A superadmin edits, adds and deletes everything. They do not join the teams: who may review a
-- page, or translate it, still follows private.is_maintainer.
create function private.is_superadmin() returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (select from public.superadmins where profile_id = private.active_profile())
$$;
create function private.may_manage(item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select private.is_maintainer(item) or private.is_superadmin()
$$;
revoke all on function private.is_superadmin(), private.may_manage(uuid) from public;
grant execute on function private.is_superadmin(), private.may_manage(uuid) to anon, authenticated;

create or replace function private.is_moderator() returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (select 1 from public.moderators where profile_id = auth.uid()) or private.is_superadmin()
$$;

create or replace function private.may_edit(item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select auth.uid() is not null and exists (
		select 1 from public.items i where i.id = may_edit.item and case
			when i.type in ('person', 'organization') then i.created_by = auth.uid()
			else private.may_manage(i.id) or not private.has_maintainer(i.id)
		end
	)
$$;

create or replace function private.may_delete(item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select auth.uid() is not null and exists (
		select 1 from public.items i where i.id = may_delete.item and i.type <> 'person' and (
			private.may_manage(i.id) or (i.created_by = auth.uid() and not private.has_maintainer(i.id))
		)
	)
$$;

create or replace function private.change_member(work uuid, member uuid, operation text, network text, identifier text) returns void
language plpgsql security definer set search_path = '' as $$
declare
	addressed_to uuid;
	entry private.team;
	target text := lower(trim(identifier));
begin
	perform private.require_account();
	perform from public.items where id=work and status='published' and type not in ('person','organization','standard') for update;
	if not found or not private.may_manage(work) then perform private.refuse('error.edit.not_yours'); end if;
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

create or replace function private.change_team(work uuid, member uuid, operation text, network text, identifier text) returns void
language plpgsql security definer set search_path = '' as $$
declare
	entry private.team;
	current_owner private.team;
	new_invitation boolean := member is null;
begin
	perform private.require_account();
	perform from public.items where id=work and status='published' and type not in ('person','organization','standard') for update;
	if not found or not private.may_manage(work) then perform private.refuse('error.edit.not_yours'); end if;

	if member is null and operation='owner' then
		if network not in ('github','x') then perform private.refuse('error.team.owner_handle'); end if;
		-- The existing invitation flow validates the handle and pins a known Auth identity.
		perform private.change_member(work,null,'contributor',network,identifier);
		select t.id into member from private.team t where t.page=work
			and t.network=change_team.network and t.identifier=lower(trim(change_team.identifier));
	end if;
	if member is null then
		perform private.change_member(work,null,operation,network,identifier);
		return;
	end if;

	select * into entry from private.team where page=work and id=member for update;
	if not found then perform private.refuse('error.team.changed'); end if;
	if operation='cancel' then
		if entry.role<>'owner' or entry.person is not null then perform private.refuse('error.team.changed'); end if;
		perform private.cancel_transfer(entry);
		return;
	end if;
	if operation in ('remove','contributor') and entry.role='maintainer' and entry.person is not null
		and not exists (select from private.team where page=work and person is not null and role<>'contributor' and id<>member)
	then perform private.refuse('error.team.last_manager'); end if;
	if operation is distinct from 'owner' or entry.role='owner' then
		perform private.change_member(work,member,operation,network,identifier);
		return;
	end if;

	select * into current_owner from private.team where page=work and role='owner' for update;
	if current_owner.id is not null and current_owner.person is null then
		perform private.cancel_transfer(current_owner);
		select * into current_owner from private.team where page=work and role='owner' for update;
	end if;
	if entry.person is not null then
		if current_owner.id=member then
			update private.team set visible=true where id=member;
			return;
		end if;
		perform private.change_member(work,member,'owner',null,null);
		return;
	end if;
	if entry.network not in ('github','x') then perform private.refuse('error.team.unverified'); end if;

	update private.team set role='maintainer',visible=false where id=current_owner.id and person is not null;
	-- A contributor may have linked their account since the original invitation.
	update private.team set role='owner',visible=true,
		recipient=coalesce(entry.recipient, (
			select case when count(distinct a.user_id)=1 then (array_agg(a.user_id))[1] end
			from auth.identities a where (a.provider=entry.network or (entry.network='x' and a.provider='twitter'))
				and lower(coalesce(a.identity_data->>'user_name',a.identity_data->>'preferred_username',a.identity_data->>'screen_name'))=entry.identifier
		)),
		previous_owner=current_owner.id,previous_visible=current_owner.visible,
		prior_role=case when not new_invitation then entry.role end,
		prior_visible=case when not new_invitation then entry.visible end,
		prior_pinned=case when not new_invitation then entry.recipient is not null end
	where id=member;
end
$$;

create or replace function private.page_team(work uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
	select coalesce(jsonb_agg(jsonb_build_object(
		'id',case when private.may_manage(work) then t.id else coalesce(p.item_id,t.id) end,'role',t.role,'visible',t.visible,'profile',p.item_id,
		'handle',case when t.network in ('x','github') then '@'||t.identifier end,
		'network',t.network
	) order by t.created_at,t.id),'[]'::jsonb)
	from private.team t join public.items i on i.id=t.page
	left join public.profiles p on p.id=t.person
	left join public.items profile on profile.id=p.item_id
	where t.page=work and i.status='published'
		and (private.may_manage(work) or (t.visible and (profile.status='published' or t.network in ('x','github'))))
$$;

create or replace function public.confirm_use(project uuid, item uuid) returns void
language plpgsql set search_path = '' as $$
declare
	me uuid := private.require_account();
begin
	if not private.may_manage(project) then
		perform private.refuse('error.link.not_yours');
	end if;
	if exists (select 1 from public.items i where i.id = item and i.is_missing) then
		perform private.refuse('error.confirm.missing');
	end if;
	update public.links l set verb = 'uses', origin = 'confirmed', author = me
	where l.from_item = project and l.to_item = item and l.verb = 'needs';
	if not found then
		perform private.refuse('error.confirm.unknown');
	end if;
end
$$;

alter policy "Maintainers confirm that a built piece is used" on public.links
	using (verb = 'needs' and private.may_manage(from_item));
alter policy "People link their own pages, under their own name" on public.links
	with check (author = (select auth.uid()) and origin = 'declared' and case
		when verb in ('uses', 'needs') then private.may_manage(from_item)
		when verb = 'maintained_by' then private.is_maintainer(from_item) or (
			not private.has_maintainer(from_item) and to_item = (select private.my_page())
			and exists (select 1 from public.items i where i.id = from_item and i.type <> 'standard')
		)
		else private.may_edit(from_item)
	end);

-- Cards also say where a page stands. New columns go last: the order of a view never changes.
create or replace view public.item_cards with (security_invoker = true) as
select
	i.id, i.type, i.is_missing, i.url, i.license, i.created_by, i.created_at,
	(
		select coalesce(jsonb_agg(jsonb_build_object(
			'lang', t.lang, 'provenance', t.provenance, 'slug', t.slug, 'title', t.title,
			'summary', t.summary, 'body', t.body, 'already', t.already, 'todo', t.todo, 'goal', t.goal)), '[]'::jsonb)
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
	private.has_maintainer(i.id) as managed, private.is_maintainer(i.id) or (select private.is_superadmin()) as can_manage,
	case when i.type='person' then private.verified(i.id) else false end as verified,
	g.stars, g.pushed_at, coalesce(c.loves,0) as loves, g.github_info,
	private.count_users(i.id) as users,
	i.stage, i.outcome, i.moved_url
from public.items i
left join public.page_counts c on c.item_id=i.id
left join public.reactions r on r.item_id=i.id and r.profile_id=(select auth.uid())
left join public.repository_stats g on i.type not in ('person','organization') and g.name=private.github_repository(i.url);
