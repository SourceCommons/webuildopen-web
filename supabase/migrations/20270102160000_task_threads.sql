-- Keep the Markdown list editable. Retired identifiers are never recycled.
create table public.request_tasks (
 id uuid primary key default gen_random_uuid(),
 item_id uuid not null references public.items(id) on delete cascade,
 place integer,
 unique(item_id, place) deferrable initially deferred
);
alter table public.request_tasks enable row level security;
revoke all on public.request_tasks from public, anon, authenticated;
grant select on public.request_tasks to anon, authenticated;
create policy visible_tasks on public.request_tasks for select using
 (place is not null and exists(select from public.items i where i.id = item_id and i.status = 'published'));

create function private.task_labels(content text) returns text[]
language sql immutable set search_path = '' as $$
 select array(select btrim(regexp_replace(line, '^\s*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]?\]\s*)?', ''))
 from regexp_split_to_table(content, '\r?\n') line where line ~ '\S')
$$;

create function private.sync_tasks(page uuid, previous text, current_list text) returns void
language plpgsql security definer set search_path = '' as $$
declare
 prior text[] := private.task_labels(previous);
 labels text[] := private.task_labels(current_list);
 ids uuid[];
 chosen uuid[];
 n integer;
 pos integer;
begin
 select array_agg(id order by place) into ids from public.request_tasks where item_id = page and place is not null;
 -- Match unchanged labels first, including moves and repeated names.
 for n in 1..cardinality(labels) loop
  pos := array_position(prior, labels[n]);
  if pos is not null then
   chosen[n] := ids[pos];
   prior[pos] := null;
  end if;
 end loop;
 update public.request_tasks set place = null where item_id = page and place is not null;
 for n in 1..cardinality(labels) loop
  if chosen[n] is null and cardinality(labels) = cardinality(prior) then
   pos := (select min(k) from generate_subscripts(prior,1) k where prior[k] is not null);
   if pos is not null then chosen[n] := ids[pos]; prior[pos] := null; end if;
  end if;
  if chosen[n] is null then
   insert into public.request_tasks(item_id,place) values(page,n);
  else
   update public.request_tasks set place = n where id = chosen[n];
  end if;
 end loop;
end
$$;
create function private.update_tasks() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.provenance = 'original' and (tg_op = 'INSERT' or old.todo is distinct from new.todo) then
  perform private.sync_tasks(new.item_id,old.todo,new.todo);
 end if;
 return new;
end
$$;
create trigger update_tasks after insert or update of todo on public.item_texts
 for each row execute function private.update_tasks();
select private.sync_tasks(item_id,'',todo) from public.item_texts where provenance = 'original' and todo <> '';
revoke all on function private.sync_tasks(uuid,text,text), private.update_tasks(), private.task_labels(text) from public, anon, authenticated;

alter table public.messages add column task_id uuid references public.request_tasks(id) on delete cascade;
grant insert(task_id), select(task_id) on public.messages to authenticated;
grant select(task_id) on public.messages to anon;
create function private.check_task_thread() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.parent_id is not null and new.task_id is distinct from
  (select task_id from public.messages where id = new.parent_id) then
  perform private.refuse('error.message.unknown');
 end if;
 if new.task_id is not null then
  perform 1 from public.request_tasks where id = new.task_id and item_id = new.item_id and place is not null for share;
  if not found then perform private.refuse('error.task.changed'); end if;
 end if;
 return new;
end
$$;
revoke all on function private.check_task_thread() from public, anon, authenticated;
create trigger check_task_thread before insert on public.messages for each row execute function private.check_task_thread();
create function public.add_task_message(item uuid, task uuid, parent uuid, lang text, body text) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare new_id uuid := gen_random_uuid();
begin
 insert into public.messages(id,item_id,author,parent_id,task_id) values(new_id,item,private.require_account(),parent,task);
 insert into public.message_texts(message_id,lang,provenance,body) values(new_id,add_task_message.lang,'original',add_task_message.body);
 return new_id;
end
$$;
revoke all on function public.add_task_message(uuid,uuid,uuid,text,text) from public, anon;
grant execute on function public.add_task_message(uuid,uuid,uuid,text,text) to authenticated;
create or replace function public.my_news(max_results integer default 50) returns setof public.revisions
language sql stable security invoker set search_path = '' as $$
	with mine as (
		select m.item_id as id from public.item_maintainers m where m.profile_id = auth.uid()
		union select i.id from public.items i where i.created_by = auth.uid()
		union select b.id from private.my_builds() as b (id)
	), followed as (
		select m.item_id as id from public.messages m where m.author = auth.uid()
	), needed as (
		select l.to_item as id from public.links l where l.verb = 'needs' and l.from_item in (select id from mine)
	)
	select r.* from public.revisions r
	where auth.uid() is not null and r.author is distinct from auth.uid()
		and (
			(r.kind <> 'created' and (
				r.item_id in (select id from mine) or r.other_item in (select id from mine)
				or (r.kind in ('message_added', 'built', 'stage_changed') and r.item_id in (select id from followed))
				or (r.kind in ('built', 'stage_changed') and r.item_id in (select id from needed))
				or (r.verb = 'solves' and r.other_item in (select id from needed))
			))
		)
	order by r.id desc limit least(max_results, 200)
$$;
