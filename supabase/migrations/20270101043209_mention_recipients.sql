-- Resolve handles at publication, never from a translation or private message.
-- Store just the recipient and source, never a second copy of the text.
create table private.mentions (
	recipient uuid not null references public.profiles on delete cascade,
	item_id uuid not null references public.items on delete cascade,
	message_id uuid references public.messages on delete cascade,
	change_id bigint references public.revisions on delete cascade,
	active boolean not null default true,
	created_at timestamptz not null default now(),
	check ((message_id is null) <> (change_id is null)),
	unique nulls not distinct (recipient, item_id, message_id)
);
create index mentions_by_source on private.mentions(item_id, message_id);
revoke all on private.mentions from public, anon, authenticated;

create function private.sync_mentions(page uuid, message uuid, change bigint, writer uuid, handles text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare people uuid[];
begin
	if writer is null or not exists (select from public.items i where i.id=page and i.status='published') then return; end if;
	people := array(select distinct p.id from public.mentioned_pages(handles) h
		join public.profiles p on p.item_id=h.item_id);
	update private.mentions a set active=false where a.active and a.item_id=page and a.message_id is not distinct from message
		and not (a.recipient=any(people));
	insert into private.mentions(recipient,item_id,message_id,change_id)
		select person,page,message,change from unnest(people) person where person<>writer
		on conflict (recipient,item_id,message_id) do update
		set active=true, change_id=excluded.change_id, created_at=excluded.created_at
		where not private.mentions.active;
end
$$;
revoke all on function private.sync_mentions(uuid,uuid,bigint,uuid,text[]) from public, anon, authenticated;
