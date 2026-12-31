-- A named X or GitHub account can be credited immediately. Only an accepted
-- membership creates a maintained_by link, which is what grants access.
alter table private.team drop constraint team_check,
	add constraint team_identity check (
		(person is not null and network is null and identifier is null)
		or (person is null and network is not null and identifier is not null
			and (role <> 'owner' or network in ('github','x')))
	),
	add column previous_owner uuid,
	add column previous_visible boolean,
	add column prior_role text check (prior_role in ('maintainer','contributor')),
	add column prior_visible boolean,
	add column prior_pinned boolean;

-- Restore the former owner on cancellation or refusal. If the final real
-- manager deletes their account, a new claimant must inherit no invitations.
create or replace function private.owner_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if old.role='contributor' or not exists (select from public.items where id=old.page) then return null; end if;
	if old.role='owner' then
		update private.team set role='owner',
			visible=case when id=old.previous_owner then old.previous_visible else visible end
		where id=(
			select id from private.team where page=old.page and role='maintainer' and person is not null
			order by (id=old.previous_owner) desc,created_at,id limit 1 for update
		);
	end if;
	if old.person is not null and not exists (
		select from private.team where page=old.page and role<>'contributor' and person is not null
	) then
		delete from private.team where page=old.page and person is null;
	end if;
	return null;
end
$$;

-- Cancellation (including a replacement) must not erase an earlier credit.
-- Deletion restores the former owner via owner_left. A refusal, in contrast,
-- simply removes the invitation.
create function private.cancel_transfer(pending private.team) returns void
language plpgsql security invoker set search_path = '' as $$
begin
	delete from private.team where id=pending.id and role='owner' and person is null;
	if found and pending.prior_role is not null then
		insert into private.team(id,page,role,visible,network,identifier,recipient,created_at)
			values(pending.id,pending.page,pending.prior_role,pending.prior_visible,pending.network,pending.identifier,
				case when pending.prior_pinned then pending.recipient end,pending.created_at);
	end if;
end
$$;
revoke all on function private.cancel_transfer(private.team) from public,anon,authenticated;

-- Keep the existing validation and permissions for ordinary changes.
alter function private.change_team(uuid,uuid,text,text,text) rename to change_member;
revoke all on function private.change_member(uuid,uuid,text,text,text) from public,anon,authenticated;

create function private.change_team(work uuid, member uuid, operation text, network text, identifier text) returns void
language plpgsql security definer set search_path = '' as $$
declare
	entry private.team;
	current_owner private.team;
	new_invitation boolean := member is null;
begin
	perform private.require_account();
	perform from public.items where id=work and status='published' and type not in ('person','organization','standard') for update;
	if not found or not private.is_maintainer(work) then perform private.refuse('error.edit.not_yours'); end if;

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
revoke all on function private.change_team(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function private.change_team(uuid,uuid,text,text,text) to authenticated;

create or replace function public.change_team(work uuid, member uuid, operation text, network text, identifier text) returns void
language sql security invoker set search_path = '' as $$ select private.change_team(work,member,operation,network,identifier) $$;

-- The accepting account must be verified, with a provider identity that
-- matches this handle. A previously linked identity stays pinned. Ambiguous
-- handles cannot confer ownership, even if the public spelling matches.
create or replace function private.team_invitations() returns table(id uuid, page uuid, role text, visible boolean)
language sql stable security definer set search_path = '' as $$
	with mine as (
		select 'email' as source, lower(u.email) as handle from auth.users u where u.id=auth.uid()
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

create or replace function private.answer_team(invitation uuid, accept boolean, expected_role text, shown boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.require_account();
	work uuid;
	existing private.team;
begin
	select t.page into work from private.team_invitations() t where t.id=invitation;
	perform from public.items where id=work for update;
	if accept is null or not exists (select from private.team_invitations() t where t.id=invitation and t.role=expected_role and t.visible=shown)
		then perform private.refuse('error.team.changed'); end if;
	select * into existing from private.team where page=work and person=me for update;
	if not accept or (existing.id is not null and expected_role<>'owner') then
		delete from private.team where id=invitation;
		return;
	end if;
	if existing.id is not null then
		-- The person may have joined under another identifier in the meantime.
		update private.team set role='contributor' where id=invitation;
		delete from private.team where id=invitation;
		update private.team set role='owner',visible=shown where id=existing.id;
	else
		update private.team set person=me, role=expected_role, recipient=null, network=null, identifier=null,
			previous_owner=null,previous_visible=null,prior_role=null,prior_visible=null,prior_pinned=null
		where id=invitation;
	end if;
	if expected_role in ('maintainer','owner') and (existing.id is null or existing.role='contributor') then
		insert into public.links(from_item,verb,to_item,author) values (work,'maintained_by',private.my_page(),me);
	end if;
end
$$;
