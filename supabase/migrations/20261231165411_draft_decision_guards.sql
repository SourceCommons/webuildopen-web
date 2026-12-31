-- Never let a client reinstate an older preview, even on a revision-only write.
drop trigger revise_agent_draft on public.agent_drafts;
create trigger revise_agent_draft before update on public.agent_drafts
	for each row execute function private.revise_agent_draft();

-- A SQL client with private schema access must also supply a reason or
-- complete the matching publication in the same transaction.
revoke execute on function private.decide_agent_draft(uuid, uuid, text) from authenticated;
create function private.finish_agent_draft(target uuid, expected uuid, reason text, work uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
	draft jsonb;
begin
	if work is null then
		perform private.decide_agent_draft(target, expected, coalesce(reason, ''));
		return;
	end if;
	select d.payload into draft from private.decide_agent_draft(target, expected, null) d;
	if not exists (
		select from public.items i join public.item_texts t on t.item_id=i.id and t.provenance='original'
		join private.team team on team.page=i.id and team.role='owner' and team.visible
		where i.id=work and i.created_by=auth.uid() and i.created_at=transaction_timestamp()
			and i.status='published' and i.type=draft->>'type' and i.is_missing=(draft->>'isMissing')::boolean
			and i.url is not distinct from (draft->>'url') and t.title=draft->>'title' and t.summary=draft->>'summary'
			and team.network=draft->>'ownerNetwork' and team.identifier=draft->>'ownerHandle'
	) then perform private.refuse('error.draft.changed'); end if;
end
$$;
revoke all on function private.finish_agent_draft(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function private.finish_agent_draft(uuid, uuid, text, uuid) to authenticated;

create or replace function public.reject_agent_draft(target uuid, expected uuid, reason text) returns void
language plpgsql security invoker set search_path = '' as $$
begin
	perform private.finish_agent_draft(target, expected, reason, null);
end
$$;

create or replace function public.approve_agent_draft(target uuid, expected uuid, maintain boolean) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	draft jsonb;
	picture text;
	page uuid;
begin
	select d.content, d.image_webp into draft, picture from public.agent_drafts d
	where d.id=target and d.revision=expected for update;
	if not found then perform private.refuse('error.draft.changed'); end if;
	page := public.publish(jsonb_build_object('item', draft, 'maintain', true));
	if coalesce(draft ->> 'body', '') <> '' or coalesce(draft ->> 'already', '') <> '' or coalesce(draft ->> 'todo', '') <> '' then
		update public.item_texts set body = coalesce(draft ->> 'body', ''),
			already = coalesce(draft ->> 'already', ''), todo = coalesce(draft ->> 'todo', '')
		where item_id = page and provenance = 'original';
		if not found then perform private.refuse('error.edit.not_yours'); end if;
	end if;
	if picture is not null then perform public.set_item_image(page, null, picture); end if;
	perform public.change_team(page, null, 'owner', draft->>'ownerNetwork', draft->>'ownerHandle');
	perform private.finish_agent_draft(target, expected, null, page);
	return page;
end
$$;
