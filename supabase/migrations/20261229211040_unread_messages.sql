-- An unread marker belongs only to the recipient. No read receipts or read timestamps.
create table public.unread_messages (
	message_id uuid primary key references public.direct_messages(id) on delete cascade,
	recipient uuid not null,
	sender uuid not null
);
create index unread_per_sender on public.unread_messages (recipient, sender);
alter table public.unread_messages enable row level security;
revoke all on public.unread_messages from public, anon, authenticated;
grant select, delete on public.unread_messages to authenticated;
create policy own_inbox on public.unread_messages for select to authenticated
	using (recipient = (select auth.uid()));
create policy mark_read on public.unread_messages for delete to authenticated
	using (recipient = (select auth.uid()));

create function private.deliver_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	insert into public.unread_messages (message_id, recipient, sender)
	values (new.id, new.recipient, new.sender);
	return null;
end
$$;
revoke all on function private.deliver_message() from public, anon, authenticated;
create trigger deliver after insert on public.direct_messages
	for each row execute function private.deliver_message();

-- There was no record of which earlier messages had already been opened.
create function public.unread_by_sender() returns jsonb
language sql stable security invoker set search_path = '' as $$
	select coalesce(jsonb_object_agg(sender, total), '{}'::jsonb) from (
		select sender, count(*) as total from public.unread_messages
		where recipient = (select auth.uid()) group by sender
	) counts
$$;
revoke all on function public.unread_by_sender() from public, anon, authenticated;
grant execute on function public.unread_by_sender() to authenticated;

-- Authors can correct the language along with the original text. The existing
-- before trigger discards obsolete translations before the primary key changes.
grant update(lang) on public.message_texts to authenticated;
drop trigger revise on public.message_texts;
create trigger revise before update of body, lang on public.message_texts
	for each row execute function private.revise_message();
