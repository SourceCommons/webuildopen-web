-- Serialize deliveries from the submission API and trusted editorial jobs alike.
-- An inbox already over capacity keeps every draft until its recipient decides.
create function private.guard_draft_capacity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	perform 1 from public.superadmins where profile_id = new.recipient for update;
	if (select count(*) from public.agent_drafts where recipient = new.recipient) >= 50 then
		perform private.refuse('error.too_fast');
	end if;
	return new;
end
$$;
revoke all on function private.guard_draft_capacity() from public, anon, authenticated;
create trigger guard_draft_capacity before insert or update of recipient on public.agent_drafts
	for each row execute function private.guard_draft_capacity();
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
	insert into public.agent_drafts (recipient, content, image_webp, image_source)
	values (owner_id, draft - 'image', draft #>> '{image,webp}', draft #>> '{image,source}') returning id into new_id;
	return new_id;
end
$$;
