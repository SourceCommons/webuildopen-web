-- The operator grants this role by verified profile id. It gives no rights on other people's pages.
create table public.superadmins (
	profile_id uuid primary key references public.profiles(id) on delete cascade,
	key_hash text unique check (key_hash ~ '^[0-9a-f]{64}$'),
	accepting boolean generated always as (key_hash is not null) stored
);
alter table public.superadmins enable row level security;
revoke all on public.superadmins from public, anon, authenticated;
grant select (profile_id, accepting), update (key_hash) on public.superadmins to authenticated;

create function private.active_profile() returns uuid
language sql stable security definer set search_path = '' as $$
	select s.user_id from auth.sessions s join auth.users u on u.id = s.user_id
	where s.user_id = auth.uid()
		and s.id = (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id')::uuid
		and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
$$;
revoke all on function private.active_profile() from public, anon, authenticated;
grant execute on function private.active_profile() to authenticated;
create policy own_role on public.superadmins to authenticated
	using (profile_id = (select private.active_profile()))
	with check (profile_id = (select private.active_profile()));

-- No page, address, community, revision or translation exists until approval.
create table public.agent_drafts (
	id uuid primary key default gen_random_uuid(),
	recipient uuid not null references public.superadmins(profile_id) on delete cascade,
	created_at timestamptz not null default now(),
	revision uuid not null default gen_random_uuid(),
	-- Editorial evidence stays private, including after approval.
	review_note text check (length(review_note) <= 1500),
	content jsonb not null check (
		jsonb_typeof(content) = 'object' and octet_length(content::text) <= 32768
		and (content ->> 'type' in ('code','data','api','model')
			or (content ->> 'type' = 'project' and content -> 'isMissing' = 'false')) is true
		and jsonb_typeof(content -> 'isMissing') is not distinct from 'boolean'
		and coalesce(length(content ->> 'title'), 0) between 1 and 80
		and coalesce(length(content ->> 'summary'), 0) between 1 and 320
	)
);
create index agent_drafts_inbox on public.agent_drafts(recipient, created_at desc);
alter table public.agent_drafts enable row level security;
revoke all on public.agent_drafts from public, anon, authenticated;
grant select, delete, update (content, revision) on public.agent_drafts to authenticated;
create policy own_inbox on public.agent_drafts to authenticated
	using (recipient = (select profile_id from public.superadmins))
	with check (recipient = (select profile_id from public.superadmins));

-- A key can only deliver to its own inbox. The database never stores the key itself.
create function private.submit_agent_draft(token text, draft jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
	owner_id uuid;
	new_id uuid;
begin
	if token ~ '^[0-9a-f]{64}$' then
		select profile_id into owner_id from public.superadmins
		where key_hash = encode(sha256(convert_to(token, 'UTF8')), 'hex') for update;
	end if;
	if owner_id is null then raise insufficient_privilege; end if;
	if (select count(*) from public.agent_drafts where recipient = owner_id) >= 500 then
		perform private.refuse('error.too_fast');
	end if;
	insert into public.agent_drafts (recipient, content) values (owner_id, draft) returning id into new_id;
	return new_id;
end
$$;

create function public.submit_agent_draft(token text, draft jsonb) returns uuid
language sql security invoker set search_path = '' as $$
	select private.submit_agent_draft(token, draft)
$$;
revoke all on function private.submit_agent_draft(text, jsonb), public.submit_agent_draft(text, jsonb)
	from public, anon, authenticated;
grant execute on function private.submit_agent_draft(text, jsonb), public.submit_agent_draft(text, jsonb) to anon;

-- Consume the exact revision shown. A concurrent approval cannot win twice.
-- A failure anywhere in publish or the extra text rolls back the deletion too.
create function public.approve_agent_draft(target uuid, expected uuid, maintain boolean) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	draft jsonb;
	page uuid;
begin
	delete from public.agent_drafts where id = target and revision = expected returning content into draft;
	if not found then perform private.refuse('error.draft.changed'); end if;
	page := public.publish(jsonb_build_object('item', draft, 'maintain', maintain and not (draft ->> 'isMissing')::boolean));
	if coalesce(draft ->> 'body', '') <> '' or coalesce(draft ->> 'already', '') <> '' or coalesce(draft ->> 'todo', '') <> '' then
		update public.item_texts set body = coalesce(draft ->> 'body', ''),
			already = coalesce(draft ->> 'already', ''), todo = coalesce(draft ->> 'todo', '')
		where item_id = page and provenance = 'original';
		if not found then perform private.refuse('error.edit.not_yours'); end if;
	end if;
	return page;
end
$$;
revoke all on function public.approve_agent_draft(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.approve_agent_draft(uuid, uuid, boolean) to authenticated;
