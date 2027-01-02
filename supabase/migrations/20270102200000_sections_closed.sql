-- A section closed as moved or stopped is not solved: it is counted apart, in sections_closed.
-- The view keeps its columns and adds one at the end.
create or replace view public.item_cards with (security_invoker = true) as
select
	i.id, i.type, i.is_missing, i.url, i.license, i.created_by, i.created_at,
	(
		select coalesce(jsonb_agg(jsonb_build_object(
			'lang', t.lang, 'provenance', t.provenance, 'slug', t.slug, 'title', t.title,
			'summary', t.summary, 'body', t.body, 'already', t.already, 'todo', t.todo, 'goal', t.goal)), '[]'::jsonb)
		from public.item_texts t where t.item_id = i.id
	) as texts,
	array(
		select c.community_id from public.item_communities c where c.item_id = i.id order by c.community_id
	) as communities,
	-- The projects that wait for a group build are the ones that need its sections.
	case when i.type = 'build' then (
		select count(distinct n.from_item) from public.links s join public.links n on n.to_item = s.from_item and n.verb = 'needs'
		where s.to_item = i.id and s.verb = 'part_of'
	) else (
		select count(distinct l.from_item) from public.links l join public.items p on p.id = l.from_item
		where l.to_item = i.id and l.verb = 'needs' and p.type = 'project'
	) end as needed_by,
	(
		select count(distinct l.from_item) from public.links l join public.items p on p.id = l.from_item
		where l.to_item = i.id and l.verb = 'uses' and p.type = 'project'
	) as used_by,
	coalesce(c.visits,0) as visits, coalesce(c.likes,0) as likes,
	coalesce(c.thanks,0) as thanks, coalesce(c.wows,0) as wows,
	r.choice as my_reaction,
	private.has_maintainer(i.id) as managed, private.is_maintainer(i.id) or (select private.is_superadmin()) as can_manage,
	case when i.type='person' then private.verified(i.id) else false end as verified,
	g.stars, g.pushed_at, coalesce(c.loves,0) as loves, g.github_info,
	private.count_users(i.id) as users,
	i.stage, i.outcome, i.moved_url, i.tags, i.tag_details,
	case when i.is_missing then private.solutions(i.id) else array[]::uuid[] end as solutions,
	i.offers,
	part.build_id,
	case when i.type = 'build' then private.works_on(i.id)
		when i.is_missing and part.build_id is not null then private.may_arrange(i.id) else false end as can_arrange,
	case when i.type = 'build' then (
		select count(*) from public.links l where l.to_item = i.id and l.verb = 'part_of'
	) else 0 end as sections,
	case when i.type = 'build' then (
		select count(*) from public.links l join public.items s on s.id = l.from_item
		where l.to_item = i.id and l.verb = 'part_of' and (s.outcome = 'solved' or (s.outcome is null and not s.is_missing))
	) else 0 end as sections_done,
	case when i.type = 'build' then (
		select count(*) from public.links l join public.items s on s.id = l.from_item
		where l.to_item = i.id and l.verb = 'part_of' and s.outcome in ('moved', 'stopped')
	) else 0 end as sections_closed
from public.items i
left join lateral (
	select b.id as build_id from public.links l join public.items b on b.id = l.to_item
	where l.from_item = i.id and l.verb = 'part_of' and b.type = 'build'
	order by b.outcome is null desc, l.created_at desc limit 1
) part on i.is_missing or i.stage is not null
left join public.page_counts c on c.item_id=i.id
left join public.reactions r on r.item_id=i.id and r.profile_id=(select auth.uid())
left join public.repository_stats g on i.type not in ('person','organization') and g.name=private.github_repository(i.url);
