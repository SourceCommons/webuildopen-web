-- Voters stay private. Deleting the message or the voter removes the vote.
create table private.message_upvotes (
	message_id uuid not null references public.messages(id) on delete cascade,
	profile_id uuid not null references public.profiles(id) on delete cascade,
	primary key (message_id, profile_id)
);
create index message_upvotes_profile on private.message_upvotes(profile_id);
alter table private.message_upvotes enable row level security;
revoke all on private.message_upvotes from public, anon, authenticated;

-- One read for the whole discussion, shared by all translations.
create function private.message_votes(page uuid)
returns table(message_id uuid, total int, mine boolean)
language sql stable security definer set search_path = '' as $$
	select m.id, count(v.profile_id)::int, coalesce(bool_or(v.profile_id = (select auth.uid())), false)
	from public.messages m
	join public.items i on i.id = m.item_id
	left join private.message_upvotes v on v.message_id = m.id
	where m.item_id = page and m.status = 'published' and i.status = 'published'
		and i.type not in ('person', 'organization')
	group by m.id
$$;
create function public.message_votes(page uuid)
returns table(message_id uuid, total int, mine boolean)
language sql stable security invoker set search_path = '' as $$
	select * from private.message_votes(page)
$$;
revoke all on function private.message_votes(uuid), public.message_votes(uuid) from public, anon, authenticated;
grant execute on function private.message_votes(uuid), public.message_votes(uuid) to anon, authenticated;

create function private.vote_message(target uuid, enabled boolean)
returns table(total int, mine boolean)
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := auth.uid();
	page uuid;
begin
	select m.item_id into page from public.messages m join public.items i on i.id = m.item_id
	where m.id = target and m.status = 'published' and i.status = 'published'
		and i.type not in ('person', 'organization');
	if me is null or page is null or enabled is null then
		perform private.refuse('error.message.unknown');
	end if;
	if enabled then
		insert into private.message_upvotes(message_id, profile_id) values(target, me) on conflict do nothing;
	else
		delete from private.message_upvotes where message_id = target and profile_id = me;
	end if;
	return query select v.total, v.mine from private.message_votes(page) v where v.message_id = target;
end
$$;
create function public.vote_message(target uuid, enabled boolean)
returns table(total int, mine boolean)
language sql security invoker set search_path = '' as $$
	select * from private.vote_message(target, enabled)
$$;
revoke all on function private.vote_message(uuid,boolean), public.vote_message(uuid,boolean) from public, anon, authenticated;
grant execute on function private.vote_message(uuid,boolean), public.vote_message(uuid,boolean) to authenticated;
