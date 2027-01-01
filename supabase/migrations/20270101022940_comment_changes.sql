-- Keep the exact comment behind each change, even for simultaneous posts.
-- The private mapping also lets News skip removed and moderated comments.
create table private.message_changes (
	change_id bigint primary key references public.revisions on delete cascade,
	message_id uuid unique references public.messages on delete set null
);
revoke all on private.message_changes from public, anon, authenticated;

create or replace function private.record_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare change_id bigint;
begin
	insert into public.revisions (item_id, author, kind) values (new.item_id, new.author, 'message_added')
	returning id into change_id;
	insert into private.message_changes values (change_id, new.id);
	return null;
end
$$;

-- A review replaces the temporary message_added change.
create function private.record_review_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	insert into private.message_changes
	select new.id, u.message_id from private.uses u
	where u.item_id = new.item_id and u.profile_id = new.author and u.message_id is not null;
	return null;
end
$$;
create trigger record_review_change after insert on public.revisions
	for each row when (new.kind = 'review_added') execute function private.record_review_change();

revoke all on function private.record_review_change() from public, anon, authenticated;

-- Link earlier comments only when the original change is unambiguous.
insert into private.message_changes
select change_id, message_id from (
	select r.id as change_id, m.id as message_id, count(*) over (partition by r.id) as messages,
		count(*) over (partition by m.id) as changes
	from public.messages m join public.revisions r
		on r.item_id=m.item_id and r.author=m.author and r.created_at=m.created_at
	where r.kind in ('message_added','review_added')
) pairs where messages=1 and changes=1;
