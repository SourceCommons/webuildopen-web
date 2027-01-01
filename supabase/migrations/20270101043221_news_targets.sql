-- Expose only the visitor's own targets. The public feed still checks visibility
-- under the caller's policies before returning any page, author or message.
create function private.news_targets() returns table(change_id bigint, message_id uuid, reason text, stamp timestamptz)
language sql stable security definer set search_path = '' as $$
	select coalesce(a.change_id,c.change_id), a.message_id, 'mention', a.created_at
	from private.mentions a left join private.message_changes c on c.message_id=a.message_id
	join public.items i on i.id=a.item_id and i.status='published'
	where a.active and a.recipient=auth.uid() and (a.message_id is null or exists (
		select from public.messages m where m.id=a.message_id and m.status='published'
	))
	union all
	select c.change_id, m.id, 'reply', m.created_at
	from public.messages parent join public.messages m on m.parent_id=parent.id and m.item_id=parent.item_id
	join private.message_changes c on c.message_id=m.id
	join public.items i on i.id=m.item_id and i.status='published'
	where m.status='published' and parent.author=auth.uid() and parent.status='published' and m.author<>auth.uid()
$$;

create function private.news_messages(changes bigint[]) returns table(change_id bigint, message_id uuid)
language sql stable security definer set search_path = '' as $$
	select c.change_id, m.id from private.message_changes c
	left join public.messages m on m.id=c.message_id and m.status='published'
		and exists (select from public.items i where i.id=m.item_id and i.status='published')
	where c.change_id=any(changes)
$$;

revoke all on function private.news_targets(), private.news_messages(bigint[]) from public, anon;
grant execute on function private.news_targets(), private.news_messages(bigint[]) to authenticated;
