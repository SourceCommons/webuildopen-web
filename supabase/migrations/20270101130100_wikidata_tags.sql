-- Tags identify subjects, independent of a team's community choices.
-- Common subjects and their bilingual aliases live in app/content/tags.json.
create function private.valid_tags(ids text[], details jsonb) returns boolean
language sql immutable strict set search_path = '' as $$
	select cardinality(ids) <= 5 and coalesce(array_ndims(ids), 1) = 1
		and cardinality(ids) = (select count(distinct id) from unnest(ids) id)
		and jsonb_array_length(details) <= 5 and octet_length(details::text) <= 16384
		and not exists (
			select from jsonb_array_elements(details) d
			where not coalesce((d->>'id') = any(ids) and d->>'id' ~ '^Q[1-9][0-9]{0,11}$'
				and jsonb_typeof(d->'name') = 'string' and length(d->>'name') between 1 and 120
				and jsonb_typeof(d->'fr') = 'string' and length(d->>'fr') <= 120
				and jsonb_array_length(coalesce(d->'aliases','[]')) <= 6
				and not exists (select from jsonb_array_elements(d->'aliases') a
					where jsonb_typeof(a) <> 'string' or length(a #>> '{}') > 80), false)
		)
		and jsonb_array_length(details) = (select count(distinct d->>'id') from jsonb_array_elements(details) d)
		and ids <@ (array[
			'Q568742', 'Q229367', 'Q23498', 'Q12271', 'Q380313', 'Q11660', 'Q333',
			'Q420', 'Q42515', 'Q77590', 'Q52139', 'Q21198', 'Q172491', 'Q2374463',
			'Q8513', 'Q37732', 'Q7150', 'Q8134', 'Q47307', 'Q483130', 'Q1071',
			'Q1069', 'Q12014035', 'Q309', 'Q8162', 'Q2539', 'Q4006', 'Q395',
			'Q309901', 'Q936', 'Q90', 'Q11633', 'Q413', 'Q178512', 'Q199687',
			'Q170978', 'Q45045', 'Q472', 'Q80993', 'Q12483', 'Q172', 'Q7590',
			'Q1034047', 'Q69883', 'Q24639'
		] || array(select d->>'id' from jsonb_array_elements(details) d))
$$;
revoke all on function private.valid_tags(text[],jsonb) from public;
grant execute on function private.valid_tags(text[],jsonb) to authenticated;

alter table public.items add column tag_details jsonb not null default '[]', add column tags text[] not null default '{}'
	check (private.valid_tags(tags,tag_details) and (tags = '{}' or
		(not is_missing and type in ('project','code','data','api','model'))));
grant insert (tags,tag_details) on public.items to authenticated;
create index items_by_tag on public.items using gin(tags);

-- Copy previous topic labels only where the subject is known. Keep the original
-- communities and links intact, including membership, feeds and shared addresses.
with subjects(space, id) as (values
	('architecture','Q12271'), ('geography','Q1071'), ('maps','Q4006'), ('mobilite','Q7590'),
	('paris','Q90'), ('sofia','Q472'), ('toronto','Q172'), ('vancouver','Q24639')
), labels as (
	select c.item_id, array_agg(s.id order by s.space) as ids
	from public.item_communities c join subjects s on s.space = c.community_id
	where not exists (select from public.item_communities u join public.items p on p.id = u.item_id
		where u.community_id = c.community_id and (p.is_missing or p.stage is not null))
	group by c.item_id
)
update public.items i set tags = labels.ids from labels
where i.id = labels.item_id and not i.is_missing and i.type in ('project','code','data','api','model');

-- Same authority as community assignment, including an unmaintained resource's author.
create function private.set_tags(item uuid, ids text[], details jsonb default '[]') returns void
language plpgsql security definer set search_path = '' as $$
begin
	perform 1 from public.items where id = item and status = 'published' for update;
	if not found or auth.uid() is null or not (private.may_manage(item)
		or (private.wrote_item(item) and not private.has_maintainer(item))) then
		perform private.refuse('error.edit.not_yours');
	end if;
	update public.items set tags = ids, tag_details = details where id = item;
end
$$;
create function public.set_tags(item uuid, ids text[], details jsonb default '[]') returns void
language sql security invoker set search_path = '' as $$ select private.set_tags(item, ids, details) $$;
revoke all on function private.set_tags(uuid,text[],jsonb), public.set_tags(uuid,text[],jsonb) from public, anon;
grant execute on function private.set_tags(uuid,text[],jsonb), public.set_tags(uuid,text[],jsonb) to authenticated;

-- Save the entire original in one insert, including for clients that only send a summary.
create or replace function private.add_item(item jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	new_id uuid := gen_random_uuid();
begin
	insert into public.items (id, type, is_missing, url, license, created_by, tags, tag_details)
	values (
		new_id, item ->> 'type', (item ->> 'isMissing')::boolean, item ->> 'url', item ->> 'license', auth.uid(),
		array(select jsonb_array_elements_text(item -> 'tags')), coalesce(item -> 'tagDetails', '[]')
	);
	insert into public.item_texts (item_id, lang, provenance, title, summary, body, already, todo)
	values (new_id, item ->> 'lang', 'original', item ->> 'title', item ->> 'summary',
		coalesce(item ->> 'body', ''), coalesce(item ->> 'already', ''), coalesce(item ->> 'todo', ''));
	-- "communities" is what the site sent before this file.
	if jsonb_array_length(coalesce(item -> 'spaces', item -> 'communities', '[]')) > 0 then
		perform private.set_spaces(
			new_id, array(select jsonb_array_elements_text(coalesce(item -> 'spaces', item -> 'communities'))),
			item ->> 'lang'
		);
	end if;
	return new_id;
end
$$;

-- Match saved names and aliases locally. Site search never leaves the database.
create function public.matching_tags(query text) returns text[]
language sql stable security invoker set search_path = '' as $$
	select array(
		select distinct d->>'id' from public.items i cross join lateral jsonb_array_elements(i.tag_details) d
		cross join lateral jsonb_array_elements_text(jsonb_build_array(d->'name',d->'fr') || coalesce(d->'aliases','[]')) word
		where i.tag_details <> '[]' and length(query) between 1 and 200 and
			(private.fold(word) = private.fold(query) or
			(length(query) >= 3 and strpos(' ' || private.fold(word), ' ' || private.fold(query)) > 0))
		limit 60
	)
$$;
revoke all on function public.matching_tags(text) from public;
grant execute on function public.matching_tags(text) to anon, authenticated;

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
	private.has_maintainer(i.id) as managed, private.is_maintainer(i.id) or (select private.is_superadmin()) as can_manage,
	case when i.type='person' then private.verified(i.id) else false end as verified,
	g.stars, g.pushed_at, coalesce(c.loves,0) as loves, g.github_info,
	private.count_users(i.id) as users,
	i.stage, i.outcome, i.moved_url, i.tags, i.tag_details
from public.items i
left join public.page_counts c on c.item_id=i.id
left join public.reactions r on r.item_id=i.id and r.profile_id=(select auth.uid())
left join public.repository_stats g on i.type not in ('person','organization') and g.name=private.github_repository(i.url);

-- Apply the choices made in the preview and approve that exact revision atomically.
create function public.approve_tagged_draft(target uuid, expected uuid, ids text[], details jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	revised uuid;
begin
	update public.agent_drafts d set content = d.content || jsonb_build_object('tags', ids, 'tagDetails', details)
	where d.id = target and d.revision = expected returning d.revision into revised;
	if not found then perform private.refuse('error.draft.changed'); end if;
	return public.approve_agent_draft(target, revised, true);
end
$$;
revoke all on function public.approve_tagged_draft(uuid,uuid,text[],jsonb) from public, anon;
grant execute on function public.approve_tagged_draft(uuid,uuid,text[],jsonb) to authenticated;
