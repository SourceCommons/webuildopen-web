alter table public.reactions drop constraint reactions_choice_check,
 add constraint reactions_choice_check check (choice in ('like', 'thanks', 'love', 'wow'));
alter table public.page_counts add column loves bigint not null default 0 check (loves >= 0);

create or replace function private.adjust_totals() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if tg_op = 'INSERT' then
		insert into public.page_counts(item_id) values(new.item_id) on conflict do nothing;
	end if;
	update public.page_counts set
		likes = likes + (case when new.choice='like' then 1 else 0 end) - (case when old.choice='like' then 1 else 0 end),
		thanks = thanks + (case when new.choice='thanks' then 1 else 0 end) - (case when old.choice='thanks' then 1 else 0 end),
		loves = loves + (case when new.choice='love' then 1 else 0 end) - (case when old.choice='love' then 1 else 0 end),
		wows = wows + (case when new.choice='wow' then 1 else 0 end) - (case when old.choice='wow' then 1 else 0 end)
	where item_id=coalesce(new.item_id, old.item_id);
	return null;
end
$$;

-- Reuse the daily request. A 404 clears these public fields along with the stars.
alter table public.repository_stats add column github_info jsonb;

create or replace function private.refresh_github() returns void
language plpgsql security definer set search_path = '' as $$
begin
	with answers as (
		select q.name, a.status_code, case when a.status_code = 200 then a.content::jsonb end as said
		from private.github_requests q join net._http_response a on a.id = q.request
		where a.status_code in (200, 404, 451)
	), kept as (
		update public.repository_stats r
		set stars = (a.said ->> 'stargazers_count')::integer, pushed_at = (a.said ->> 'pushed_at')::timestamptz,
			github_info = case when a.status_code = 200 then jsonb_build_object(
				'owner', a.said #>> '{owner,login}', 'organization', a.said #>> '{owner,type}' = 'Organization',
				'language', a.said ->> 'language', 'homepage', a.said ->> 'homepage',
				'license', a.said -> 'license'
			) end
		from answers a where a.name = r.name
	)
	update private.github_requests q set answered_at = now(), request = null
	from answers a where a.name = q.name;

	insert into public.repository_stats (name)
	select distinct private.github_repository(i.url) from public.items i
	where private.github_repository(i.url) is not null and i.status = 'published'
		and i.type not in ('person', 'organization')
	on conflict do nothing;
	delete from public.repository_stats r where not exists (
		select 1 from public.items i where private.github_repository(i.url) = r.name and i.status = 'published'
			and i.type not in ('person', 'organization')
	);

	-- An answer is read an hour after its request: this makes one request a day.
	-- GitHub answers 60 an hour without a key.
	insert into private.github_requests as q (name, request, asked_at)
	select due.name, net.http_get(
		url := 'https://api.github.com/repos/' || due.name,
		headers := '{"Accept": "application/vnd.github+json"}'::jsonb, timeout_milliseconds := 10000
	), now()
	from (
		select r.name from public.repository_stats r left join private.github_requests w on w.name = r.name
		where w.answered_at is null or w.answered_at < now() - interval '22 hours 30 minutes'
		order by w.asked_at nulls first limit 50
	) due
	on conflict (name) do update set request = excluded.request, asked_at = excluded.asked_at;
end
$$;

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
	r.choice as my_reaction,
	private.has_maintainer(i.id) as managed, private.is_maintainer(i.id) as can_manage,
	case when i.type='person' then private.verified(i.id) else false end as verified,
	g.stars, g.pushed_at, coalesce(c.loves,0) as loves, g.github_info
from public.items i
left join public.page_counts c on c.item_id=i.id
left join public.reactions r on r.item_id=i.id and r.profile_id=(select auth.uid())
left join public.repository_stats g on i.type not in ('person','organization') and g.name=private.github_repository(i.url);
