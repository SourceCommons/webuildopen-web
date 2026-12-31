-- A draft image stays behind the inbox policies. No external request is made
-- when previewing it. Only approval creates a public item image.
alter table public.agent_drafts
	add column image_webp text,
	add column image_source public.https_url,
	add constraint draft_image check (
		(image_webp is null and image_source is null) or
		(image_webp is not null and image_source is not null and content->'isMissing' = 'false'
			and length(image_webp) <= 400000
			and octet_length(decode(image_webp, 'base64')) between 20 and 299999
			and substr(decode(image_webp, 'base64'), 1, 4) = 'RIFF'::bytea
			and substr(decode(image_webp, 'base64'), 9, 4) = 'WEBP'::bytea
			and substr(decode(image_webp, 'base64'), 13, 4) in ('VP8 '::bytea, 'VP8L'::bytea, 'VP8X'::bytea))
	);
grant update (image_webp, image_source) on public.agent_drafts to authenticated;
revoke delete on public.agent_drafts from authenticated;

create function private.revise_agent_draft() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
	new.revision := gen_random_uuid();
	return new;
end
$$;
revoke all on function private.revise_agent_draft() from public, anon, authenticated;
create trigger revise_agent_draft before update of content, image_webp, image_source on public.agent_drafts
	for each row execute function private.revise_agent_draft();

-- Keep the editorial decision, without the picture, agent notes or key.
create table public.agent_draft_refusals (
	id uuid primary key,
	recipient uuid not null references public.superadmins(profile_id) on delete cascade,
	rejected_at timestamptz not null default now(),
	title text not null,
	url text,
	summary text not null,
	reason text not null check (reason ~ '[^[:space:]]' and length(reason) <= 1000)
);
create index draft_decisions on public.agent_draft_refusals(recipient, rejected_at desc);
alter table public.agent_draft_refusals enable row level security;
revoke all on public.agent_draft_refusals from public, anon, authenticated;
grant select on public.agent_draft_refusals to authenticated;
create policy own_decisions on public.agent_draft_refusals for select to authenticated
	using (recipient = (select profile_id from public.superadmins));

-- Only the two decision RPCs consume a revision. Recheck the active session
-- here since the caller has no direct delete or history insert privilege.
create function private.decide_agent_draft(target uuid, expected uuid, reason text)
returns table(payload jsonb, picture text)
language plpgsql security definer set search_path = '' as $$
declare
	entry public.agent_drafts;
begin
	if reason is not null and (reason !~ '[^[:space:]]' or length(reason) > 1000) then
		perform private.refuse('error.draft.reason');
	end if;
	delete from public.agent_drafts
	where id = target and revision = expected and has_owner and recipient = private.active_profile()
	returning * into entry;
	if not found then perform private.refuse('error.draft.changed'); end if;
	if reason is not null then
		insert into public.agent_draft_refusals(id, recipient, title, url, summary, reason)
		values (entry.id, entry.recipient, entry.content->>'title', entry.content->>'url', entry.content->>'summary', btrim(reason));
	end if;
	return query select entry.content, entry.image_webp;
end
$$;

create function public.reject_agent_draft(target uuid, expected uuid, reason text) returns void
language plpgsql security invoker set search_path = '' as $$
begin
	perform private.decide_agent_draft(target, expected, coalesce(reason, ''));
end
$$;
revoke all on function private.decide_agent_draft(uuid, uuid, text), public.reject_agent_draft(uuid, uuid, text)
	from public, anon, authenticated;
grant execute on function private.decide_agent_draft(uuid, uuid, text), public.reject_agent_draft(uuid, uuid, text)
	to authenticated;

create or replace function public.approve_agent_draft(target uuid, expected uuid, maintain boolean) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	draft jsonb;
	picture text;
	page uuid;
begin
	select d.payload, d.picture into draft, picture from private.decide_agent_draft(target, expected, null) d;
	page := public.publish(jsonb_build_object('item', draft, 'maintain', true));
	if coalesce(draft ->> 'body', '') <> '' or coalesce(draft ->> 'already', '') <> '' or coalesce(draft ->> 'todo', '') <> '' then
		update public.item_texts set body = coalesce(draft ->> 'body', ''),
			already = coalesce(draft ->> 'already', ''), todo = coalesce(draft ->> 'todo', '')
		where item_id = page and provenance = 'original';
		if not found then perform private.refuse('error.edit.not_yours'); end if;
	end if;
	if picture is not null then perform public.set_item_image(page, null, picture); end if;
	perform public.change_team(page, null, 'owner', draft->>'ownerNetwork', draft->>'ownerHandle');
	return page;
end
$$;

create or replace function private.submit_agent_draft(token text, draft jsonb) returns uuid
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
	insert into public.agent_drafts (recipient, content, image_webp, image_source)
	values (owner_id, draft - 'image', draft #>> '{image,webp}', draft #>> '{image,source}') returning id into new_id;
	return new_id;
end
$$;
