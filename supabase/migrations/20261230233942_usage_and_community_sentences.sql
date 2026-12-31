-- How many people use a page, and one sentence about each community.

-- Only the number leaves this table. Whoever looks after the page is not counted.
create function private.count_users(work uuid) returns bigint
language sql stable security definer set search_path = '' as $$
	select count(*) from private.uses u where u.item_id = work and not private.is_on_team(work, u.profile_id)
$$;
revoke all on function private.count_users(uuid) from public, anon, authenticated;
grant execute on function private.count_users(uuid) to anon, authenticated;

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
	g.stars, g.pushed_at, coalesce(c.loves,0) as loves, g.github_info,
	private.count_users(i.id) as users
from public.items i
left join public.page_counts c on c.item_id=i.id
left join public.reactions r on r.item_id=i.id and r.profile_id=(select auth.uid())
left join public.repository_stats g on i.type not in ('person','organization') and g.name=private.github_repository(i.url);

-- Written once for a community, in each language. Nobody changes it from the site.
alter table public.community_texts add column summary text check (char_length(summary) between 1 and 200);

create or replace view public.space_cards with (security_invoker = true) as
select
	c.id, used.uses,
	(
		select coalesce(jsonb_agg(jsonb_build_object('lang', t.lang, 'slug', t.slug, 'name', t.name, 'summary', t.summary)), '[]'::jsonb)
		from public.community_texts t where t.community_id = c.id
	) as texts,
	(select count(*) from public.community_members m where m.community_id = c.id) as members
from public.communities c
cross join lateral (
	select count(*) as uses from public.item_communities u
	join public.items i on i.id = u.item_id where u.community_id = c.id
) used
where used.uses > 0;
