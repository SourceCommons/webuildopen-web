-- Only totals survive a visit. Both versions of an item share one counter.
create table public.page_counts (
	item_id uuid primary key references public.items(id) on delete cascade,
	visits bigint not null default 0 check (visits >= 0),
	likes bigint not null default 0 check (likes >= 0),
	thanks bigint not null default 0 check (thanks >= 0),
	wows bigint not null default 0 check (wows >= 0)
);
create table public.reactions (
	item_id uuid not null references public.items(id) on delete cascade,
	profile_id uuid not null references public.profiles(id) on delete cascade,
	choice text not null check (choice in ('like', 'thanks', 'wow')),
	primary key (profile_id, item_id)
);
create index reactions_item on public.reactions(item_id);
alter table public.page_counts enable row level security;
alter table public.reactions enable row level security;
revoke all on public.page_counts, public.reactions from public, anon, authenticated;
grant select on public.page_counts, public.reactions to anon, authenticated;
create policy public_totals on public.page_counts for select to anon, authenticated using (
	exists (select 1 from public.items i where i.id = item_id and i.status = 'published')
);
create policy own_choice on public.reactions for select to authenticated using (profile_id = (select auth.uid()));

-- Atomic even when several people react at once. A deleted account removes its votes.
create function private.adjust_totals() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if tg_op = 'INSERT' then
		insert into public.page_counts(item_id) values(new.item_id) on conflict do nothing;
	end if;
	update public.page_counts set
		likes = likes + (case when new.choice='like' then 1 else 0 end) - (case when old.choice='like' then 1 else 0 end),
		thanks = thanks + (case when new.choice='thanks' then 1 else 0 end) - (case when old.choice='thanks' then 1 else 0 end),
		wows = wows + (case when new.choice='wow' then 1 else 0 end) - (case when old.choice='wow' then 1 else 0 end)
	where item_id=coalesce(new.item_id, old.item_id);
	return null;
end
$$;
revoke all on function private.adjust_totals() from public, anon, authenticated;
create trigger count_reaction after insert or update or delete on public.reactions
	for each row execute function private.adjust_totals();

create function private.visit_page(page uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare total bigint;
begin
	insert into public.page_counts(item_id, visits)
	select id, 1 from public.items where id=page and status='published' and type not in ('person','organization')
	on conflict (item_id) do update set visits=public.page_counts.visits+1 returning visits into total;
	return total;
end
$$;
create function public.visit_page(page uuid) returns bigint
language sql security invoker set search_path = '' as $$ select private.visit_page(page) $$;
revoke all on function private.visit_page(uuid), public.visit_page(uuid) from public, anon, authenticated;
grant execute on function private.visit_page(uuid), public.visit_page(uuid) to anon, authenticated;

create function private.react(page uuid, reaction text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
	if me is null or not exists (
		select 1 from public.items i where i.id=page and i.status='published' and i.type not in ('person','organization')
	) then perform private.refuse('error.item.unknown'); end if;
	if reaction is null then
		delete from public.reactions where profile_id=me and item_id=page;
	else
		insert into public.reactions(profile_id, item_id, choice) values(me, page, reaction)
		on conflict (profile_id, item_id) do update set choice=excluded.choice
		where public.reactions.choice is distinct from excluded.choice;
	end if;
end
$$;
create function public.react(page uuid, reaction text) returns void
language sql security invoker set search_path = '' as $$ select private.react(page, reaction) $$;
revoke all on function private.react(uuid,text), public.react(uuid,text) from public, anon, authenticated;
grant execute on function private.react(uuid,text), public.react(uuid,text) to authenticated;

create or replace view public.item_cards with (security_invoker = true) as
select
	i.id, i.type, i.is_missing, i.url, i.license, i.created_by, i.created_at,
	(
		select coalesce(jsonb_agg(jsonb_build_object(
			'lang', t.lang, 'provenance', t.provenance, 'slug', t.slug, 'title', t.title,
			'summary', t.summary, 'body', t.body, 'already', t.already, 'todo', t.todo
		)), '[]'::jsonb)
		from public.item_texts t where t.item_id = i.id
	) as texts,
	array(
		select c.community_id from public.item_communities c where c.item_id = i.id order by c.community_id
	) as communities,
	(
		select count(distinct l.from_item) from public.links l join public.items p on p.id = l.from_item
		where l.to_item = i.id and l.verb = 'needs' and p.type = 'project'
	) as needed_by,
	(
		select count(distinct l.from_item) from public.links l join public.items p on p.id = l.from_item
		where l.to_item = i.id and l.verb = 'uses' and p.type = 'project'
	) as used_by,
	coalesce(c.visits,0) as visits, coalesce(c.likes,0) as likes,
	coalesce(c.thanks,0) as thanks, coalesce(c.wows,0) as wows,
	r.choice as my_reaction
from public.items i
left join public.page_counts c on c.item_id=i.id
left join public.reactions r on r.item_id=i.id and r.profile_id=(select auth.uid());
