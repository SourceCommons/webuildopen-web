-- Keep older uncredited submissions out of the queue until a source is checked.
alter table public.agent_drafts add column has_owner boolean generated always as (
	(jsonb_typeof(content->'ownerHandle') = 'string' and
		case content->>'ownerNetwork'
			when 'github' then content->>'ownerHandle' ~ '^[a-z0-9]([a-z0-9-]{0,37}[a-z0-9])?$'
				and content->>'ownerHandle' not like '%--%'
			when 'x' then content->>'ownerHandle' ~ '^[a-z0-9_]{1,15}$'
			else false
		end) is true
) stored;
alter table public.agent_drafts add constraint draft_requires_owner check (has_owner) not valid;
create policy credited_drafts on public.agent_drafts as restrictive for select to authenticated using (has_owner);

-- A publisher may opt into ownership while creating their own page. Both
-- creation fields are fixed by the database. Later claims, including those
-- made by resolving a request or inserting a link, require an active admin.
create policy "Only superadmins can claim existing pages" on public.links as restrictive
	for insert to authenticated with check (
		verb <> 'maintained_by' or (select exists (select profile_id from public.superadmins))
		or exists (select from public.items i where i.id = from_item
			and i.created_by = (select auth.uid()) and i.created_at = transaction_timestamp())
	);

-- Keep the former RPC argument for clients in flight. Approval always retains
-- the reviewer as maintainer, including on requests. The named account gets
-- credit immediately and rights only through the normal verified invitation.
create or replace function public.approve_agent_draft(target uuid, expected uuid, maintain boolean) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	draft jsonb;
	page uuid;
begin
	delete from public.agent_drafts where id = target and revision = expected and has_owner returning content into draft;
	if not found then perform private.refuse('error.draft.changed'); end if;
	page := public.publish(jsonb_build_object('item', draft, 'maintain', true));
	if coalesce(draft ->> 'body', '') <> '' or coalesce(draft ->> 'already', '') <> '' or coalesce(draft ->> 'todo', '') <> '' then
		update public.item_texts set body = coalesce(draft ->> 'body', ''),
			already = coalesce(draft ->> 'already', ''), todo = coalesce(draft ->> 'todo', '')
		where item_id = page and provenance = 'original';
		if not found then perform private.refuse('error.edit.not_yours'); end if;
	end if;
	perform public.change_team(page, null, 'owner', draft->>'ownerNetwork', draft->>'ownerHandle');
	return page;
end
$$;
