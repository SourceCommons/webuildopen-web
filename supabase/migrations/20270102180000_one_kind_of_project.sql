-- Code, data, an API or a model that exists is a project that others reuse: the site has one page and one list for both.
-- What it was is kept in "offers". A request keeps its type, which nobody reads any more.

-- No history line and no new date: nobody edited these pages.
alter table public.items disable trigger user;
update public.items set type = 'project', offers = array[type]
where not is_missing and type in ('code', 'data', 'api', 'model');
alter table public.items enable trigger user;

-- Older forms and the agents still send the former types. This runs after "guard_item", which checks the rights.
create function private.one_kind() returns trigger
language plpgsql set search_path = '' as $$
begin
	if not new.is_missing and new.type in ('code', 'data', 'api', 'model') then
		new.offers := array(select distinct one from unnest(new.offers || new.type) one order by one);
		new.type := 'project';
	end if;
	return new;
end
$$;
create trigger one_kind before insert or update of type, is_missing on public.items
for each row execute function private.one_kind();

-- A draft sent as data is now published as a project that offers data.
create or replace function private.finish_agent_draft(target uuid, expected uuid, reason text, work uuid) returns void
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
			and i.status='published' and (i.type=draft->>'type' or (i.type='project' and draft->>'type' = any (i.offers))) and i.is_missing=(draft->>'isMissing')::boolean
			and i.url is not distinct from (draft->>'url') and t.title=draft->>'title' and t.summary=draft->>'summary'
			and team.network=draft->>'ownerNetwork' and team.identifier=draft->>'ownerHandle'
	) then perform private.refuse('error.draft.changed'); end if;
end
$$;
