-- We Build Open: the stars and the last push of each GitHub repository.
-- The database asks GitHub once a day per repository, so that no visitor ever
-- triggers a request. It needs no key: these numbers are public.

-- "ruth/letters", in lower case, or null when the address is not on GitHub.
create function private.github_repository(url text) returns text
language sql immutable set search_path = '' as $$
	select nullif(regexp_replace(
		substring(lower(url) from '^https://(?:www\.)?github\.com/([a-z0-9_.-]{1,100}/[a-z0-9_.-]{1,100})(?:[/?#]|$)'),
		'\.git$', ''
	), '')
$$;
grant execute on function private.github_repository(text) to anon, authenticated;

-- Without stars: asked for, and not answered yet, or no longer public.
create table public.repository_stats (
	name text primary key,
	stars integer,
	pushed_at timestamptz
);
alter table public.repository_stats enable row level security;
revoke all on public.repository_stats from anon, authenticated;
grant select on public.repository_stats to anon, authenticated;
create policy "everyone reads" on public.repository_stats for select to anon, authenticated using (true);

create table private.github_requests (
	name text primary key references public.repository_stats (name) on delete cascade,
	-- The number of the request that waits for its answer.
	request bigint,
	asked_at timestamptz not null default now(),
	answered_at timestamptz
);
alter table private.github_requests enable row level security;
revoke all on private.github_requests from public, anon, authenticated;

-- Reads the answers to the last requests, then asks again for what is a day old.
-- Runs every hour, and does nothing when nothing is due. A request that failed
-- is sent again an hour later, and the former numbers stay in the meantime.
create function private.refresh_github() returns void
language plpgsql security definer set search_path = '' as $$
begin
	with answers as (
		select q.name, a.status_code, case when a.status_code = 200 then a.content::jsonb end as said
		from private.github_requests q join net._http_response a on a.id = q.request
		where a.status_code in (200, 404, 451)
	), kept as (
		update public.repository_stats r
		set stars = (a.said ->> 'stargazers_count')::integer, pushed_at = (a.said ->> 'pushed_at')::timestamptz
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
revoke all on function private.refresh_github() from public, anon, authenticated;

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
	g.stars, g.pushed_at
from public.items i
left join public.page_counts c on c.item_id=i.id
left join public.reactions r on r.item_id=i.id and r.profile_id=(select auth.uid())
left join public.repository_stats g on i.type not in ('person','organization') and g.name=private.github_repository(i.url);

-- Supabase has both extensions. The databases of the tests have neither.
do $$
begin
	if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
		create extension if not exists pg_cron with schema pg_catalog;
		create extension if not exists pg_net with schema extensions;
		perform cron.schedule('refresh-github', '23 * * * *', $job$
			select private.refresh_github();
			delete from cron.job_run_details where end_time < now() - interval '7 days';
		$job$);
	end if;
end
$$;
