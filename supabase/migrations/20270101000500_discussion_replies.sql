-- Keep the thread key after deletion. A removed comment leaves its replies together,
-- without retaining the deleted text or author. Only a live root may receive replies.
alter table public.messages add column parent_id uuid;
create index messages_by_parent on public.messages(parent_id) where parent_id is not null;

create function private.check_discussion_parent() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	-- A client may choose its message id, but cannot take over an orphaned thread.
	if exists (select 1 from public.messages where parent_id = new.id) then
		perform private.refuse('error.message.unknown');
	end if;
	if new.parent_id is not null then
		perform 1 from public.messages m join public.items i on i.id = m.item_id
		where m.id = new.parent_id and m.item_id = new.item_id and m.parent_id is null
			and m.status = 'published' and i.status = 'published' and i.type not in ('person', 'organization')
			and not exists (select 1 from private.uses u where u.message_id = m.id)
		for share of m, i;
		if not found then perform private.refuse('error.message.unknown'); end if;
	end if;
	return new;
end
$$;
revoke all on function private.check_discussion_parent() from public, anon, authenticated;
create trigger check_discussion_parent before insert on public.messages
	for each row execute function private.check_discussion_parent();
grant insert(parent_id) on public.messages to authenticated;

-- Keep the existing add_message signature for top-level comments and older clients.
create function public.add_reply(item uuid, parent uuid, lang text, body text) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	new_id uuid := gen_random_uuid();
begin
	if parent is null then raise exception 'error.message.unknown'; end if;
	insert into public.messages (id, item_id, author, parent_id) values (new_id, item, private.require_account(), parent);
	insert into public.message_texts (message_id, lang, provenance, body)
	values (new_id, add_reply.lang, 'original', add_reply.body);
	return new_id;
end
$$;
revoke all on function public.add_reply(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.add_reply(uuid, uuid, text, text) to authenticated;
