-- Suggestions once written as messages become links. The words stay in the discussion.
-- The history and the news already told them, so the triggers of the links rest meanwhile.
alter table public.links disable trigger user;
insert into public.links (from_item, verb, to_item, author, created_at)
select distinct on (m.solution_id, m.item_id) m.solution_id, 'solves', m.item_id, m.author, m.created_at
from public.messages m
join public.items r on r.id = m.item_id
join public.items w on w.id = m.solution_id
where m.status = 'published' and r.is_missing and w.type in ('project','code','data','api','model') and not w.is_missing
	and exists (select from public.message_texts t where t.message_id = m.id and t.provenance = 'original')
order by m.solution_id, m.item_id, m.created_at
on conflict do nothing;
alter table public.links enable trigger user;

create or replace function private.solutions(request_id uuid) returns uuid[]
language sql stable security invoker set search_path = '' as $$
	select array(
		select w.id from public.links l join public.items w on w.id = l.from_item
		where l.to_item = request_id and l.verb = 'solves'
			and w.status = 'published' and w.outcome is null and not w.is_missing
		order by l.created_at, w.id
	)
$$;

drop function public.add_solution(uuid,uuid,text,text);
drop trigger guard_solution on public.messages;
drop function private.guard_solution();
alter table public.messages drop column solution_id;

-- A group build is a page of its own. A request that had become one is a request again, with its goal and its team.
drop function public.open_build(uuid,text,text);
drop function private.open_build(uuid,text,text);
alter table public.items disable trigger user;
update public.items set stage = null where stage = 'build';
alter table public.items enable trigger user;
alter table public.items drop constraint stage_matches_page, drop constraint items_stage_check,
	add constraint items_stage_check check (stage = 'live'),
	add constraint stage_matches_page check (stage is null or not is_missing);

create or replace function private.move_stage(item uuid, target text, outcome text, address text) returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.require_account();
	page public.items;
begin
	select * into page from public.items i where i.id = move_stage.item and i.status = 'published' for update;
	if page.id is null then perform private.refuse('error.item.unknown'); end if;
	-- The team of a group build says when a section is done, and opens it again.
	if not (private.leads(item) or private.is_moderator()
		or (page.is_missing and private.may_arrange(item) and (target = 'open' or (target = 'closed' and outcome = 'solved')))) then
		perform private.refuse('error.stage.not_yours');
	end if;
	if not (page.is_missing or page.stage is not null or page.type = 'build') then perform private.refuse('error.stage.changed'); end if;
	if target = 'open' and page.outcome is not null then
		update public.items i set outcome = null, moved_url = null, updated_at = now() where i.id = page.id;
	elsif target = 'closed' and page.outcome is null then
		if move_stage.outcome is null or move_stage.outcome not in ('solved', 'moved', 'stopped') then
			perform private.refuse('error.stage.outcome');
		end if;
		if move_stage.outcome = 'moved' and (address is null or address !~ '^https://' or char_length(address) > 500) then
			perform private.refuse('error.url');
		end if;
		update public.items i set outcome = move_stage.outcome,
			moved_url = case when move_stage.outcome = 'moved' then address end, updated_at = now()
		where i.id = page.id;
	else
		perform private.refuse('error.stage.changed');
	end if;
	insert into public.revisions (item_id, author, kind, after, url) values (
		page.id, me, 'stage_changed',
		jsonb_strip_nulls(jsonb_build_object('stage', target, 'outcome', case when target = 'closed' then move_stage.outcome end)),
		case when target = 'closed' and move_stage.outcome = 'moved' then address end
	);
end
$$;
