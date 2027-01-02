-- Only the recipient of an agent draft can expose a preview. The assignment,
-- notes and source never leave the inbox. Changing the assignment rotates the link.
alter table public.agent_drafts
	add column hold_id uuid unique,
	add column hold_request uuid references public.items(id) on delete set null,
	add column hold_network text check (hold_network in ('email','github','x')),
	add column hold_identifier text;
create index held_by_request on public.agent_drafts(hold_request) where hold_id is not null;

create function private.hold_project(target uuid, expected uuid, request_id uuid, network text, identifier text)
returns void language plpgsql security definer set search_path = '' as $$
begin
	if network is not null then
		if not coalesce(case network
			when 'github' then identifier ~ '^[a-z0-9]([a-z0-9-]{0,37}[a-z0-9])?$' and identifier not like '%--%'
			when 'x' then identifier ~ '^[a-z0-9_]{1,15}$'
			when 'email' then char_length(identifier)<=254 and identifier ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
			end,false) then perform private.refuse('error.team.identifier'); end if;
		if request_id is not null and not exists (select from public.items where id=request_id and is_missing
			and status='published' and outcome is null) then perform private.refuse('error.item.unknown'); end if;
	end if;
	update public.agent_drafts d set revision=gen_random_uuid(),
		hold_id=case when network is not null then gen_random_uuid() end,
		hold_request=case when network is not null then request_id end,
		hold_network=network,hold_identifier=case when network is not null then lower(identifier) end
	where d.id=target and d.revision=expected and d.recipient=private.active_profile()
		and d.content->'isMissing'='false' and d.has_owner;
	if not found then perform private.refuse('error.draft.changed'); end if;
end
$$;

create function private.held_projects(request_id uuid, preview uuid) returns setof jsonb
language sql stable security definer set search_path = '' as $$
	select jsonb_build_object('id',d.hold_id,'request',d.hold_request,
		'title',d.content->>'title','summary',d.content->>'summary','lang',d.content->>'lang',
		'url',d.content->>'url','body',d.content->>'body','network',d.hold_network,
		'eligible',case when private.active_profile() is null then false
			else coalesce(private.expert_identity()->>d.hold_network=d.hold_identifier,false) end)
	from public.agent_drafts d where d.hold_id is not null and d.content->'isMissing'='false'
		and ((preview is not null and d.hold_id=preview) or (preview is null and d.hold_request=request_id))
		and (d.hold_request is null or exists (select from public.items where id=d.hold_request and status='published'))
	order by d.created_at desc
$$;

create function private.claim_project(preview uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
	d public.agent_drafts;
	page uuid;
	payload jsonb;
begin
	select * into d from public.agent_drafts where hold_id=preview for update;
	if not found or private.active_profile() is null or d.content->'isMissing' is distinct from 'false'::jsonb
		or coalesce(private.expert_identity()->>d.hold_network,'')<>d.hold_identifier
		then perform private.refuse('error.draft.owner'); end if;
	payload := jsonb_build_object('item', d.content - 'ownerNetwork' - 'ownerHandle','maintain',true);
	if d.hold_request is not null then
		perform 1 from public.items where id=d.hold_request and status='published' and is_missing and outcome is null for share;
		if not found then perform private.refuse('error.stage.closed'); end if;
		payload := payload || jsonb_build_object('forRequest',d.hold_request);
	end if;
	page := public.publish(payload);
	if d.image_webp is not null then perform public.set_item_image(page,null,d.image_webp); end if;
	delete from public.agent_drafts where id=d.id;
	return page;
end
$$;

create function public.hold_project(target uuid, expected uuid, request_id uuid, network text, identifier text)
returns void language sql security invoker set search_path = '' as $$
	select private.hold_project(target, expected, request_id, network, identifier)
$$;
create function public.claim_project(preview uuid) returns uuid language sql security invoker set search_path = '' as $$
	select private.claim_project(preview)
$$;
create function public.held_projects(request_id uuid, preview uuid) returns setof jsonb
language sql stable security invoker set search_path = '' as $$ select * from private.held_projects(request_id,preview) $$;
revoke all on function private.hold_project(uuid,uuid,uuid,text,text),public.hold_project(uuid,uuid,uuid,text,text),
	private.claim_project(uuid),public.claim_project(uuid),private.held_projects(uuid,uuid),public.held_projects(uuid,uuid)
	from public,anon,authenticated;
grant execute on function private.hold_project(uuid,uuid,uuid,text,text),public.hold_project(uuid,uuid,uuid,text,text),
	private.claim_project(uuid),public.claim_project(uuid) to authenticated;
grant execute on function private.held_projects(uuid,uuid),public.held_projects(uuid,uuid) to anon,authenticated;
