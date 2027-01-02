-- A group build is a page of its own that gathers requests. Each request becomes
-- a section: it keeps its address, its discussion and its own goal. The link
-- "part_of" says which group build a request belongs to, so the history, the
-- news and the pages on both sides follow without anything else to fill in.
-- A project or a resource offers a solution to a request with the link "solves".
alter table public.items drop constraint items_type_check;
alter table public.items add constraint items_type_check
	check (type in ('project', 'code', 'data', 'api', 'model', 'standard', 'build', 'person', 'organization'));
alter table public.items add constraint build_is_a_page
	check (type <> 'build' or (not is_missing and url is null and license is null and stage is null));

-- What a project lets others reuse, besides being a project.
alter table public.items add column offers text[] not null default '{}';
alter table public.items add constraint only_projects_offer
	check (offers <@ array['code', 'data', 'api', 'model'] and cardinality(offers) <= 4 and (offers = '{}' or type = 'project'));
grant insert (offers), update (offers) on public.items to authenticated;

alter table public.links drop constraint links_verb_check;
alter table public.links add constraint links_verb_check
	check (verb in ('uses', 'follows', 'needs', 'maintained_by', 'derived_from', 'part_of', 'solves'));
create index sections_of_build on public.links (to_item) where verb = 'part_of';

-- Room for the boxes of a list of tasks.
alter table public.item_texts drop constraint item_texts_todo_check;
alter table public.item_texts add constraint item_texts_todo_check check (char_length(todo) <= 2000);
-- A request can say from the start how everyone will know it has succeeded.
grant insert (goal) on public.item_texts to authenticated;

-- The open group build that a request belongs to.
create function private.build_of(request uuid) returns uuid
language sql stable security definer set search_path = '' as $$
	select b.id from public.links l join public.items b on b.id = l.to_item
	where l.from_item = request and l.verb = 'part_of' and b.type = 'build' and b.outcome is null and b.status = 'published'
	limit 1
$$;

-- The whole team of a group build takes care of its sections, contributors included.
create function private.works_on(build uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select auth.uid() is not null and exists (select from public.items b where b.id = build and b.type = 'build')
		and (private.is_on_team(build, auth.uid()) or private.is_superadmin())
$$;

-- Who decides for a request: its team or its author, and the team of its group build.
create function private.may_arrange(request uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select private.leads(request) or private.works_on(private.build_of(request))
$$;

create function private.may_unlink(from_item uuid, verb text, to_item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select case verb
		when 'solves' then private.may_arrange(to_item)
		when 'part_of' then private.works_on(to_item) or (private.leads(from_item)
			and exists (select from public.items b where b.id = to_item and b.type = 'build'))
		else false
	end
$$;

-- The group builds whose team the signed-in person belongs to, with their sections.
create function private.my_builds() returns setof uuid
language sql stable security definer set search_path = '' as $$
	with builds as (
		select b.id from private.team t join public.items b on b.id = t.page
		where t.person = auth.uid() and b.type = 'build' and b.status = 'published'
	)
	select id from builds
	union select l.from_item from public.links l where l.verb = 'part_of' and l.to_item in (select id from builds)
$$;

create or replace function private.may_edit(item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select auth.uid() is not null and exists (
		select 1 from public.items i where i.id = may_edit.item and case
			when i.type in ('person', 'organization') then i.created_by = auth.uid()
			when i.is_missing and private.build_of(i.id) is not null then private.may_manage(i.id) or private.may_arrange(i.id)
			else private.may_manage(i.id) or not private.has_maintainer(i.id)
		end
	)
$$;

-- Offering a solution relies on nobody. A group build relies on its sections.
create or replace function private.is_counted_on(item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (
		select 1 from public.links l join public.items i on i.id = l.to_item
		where l.to_item = is_counted_on.item and (i.is_missing or i.type = 'standard') and l.verb <> 'solves'
			and not private.is_maintainer(l.from_item)
	) or exists (
		select from public.items i where i.id = is_counted_on.item and i.is_missing
			and private.build_of(i.id) is not null and not private.works_on(private.build_of(i.id))
	)
$$;

create or replace function private.guard_link() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	here public.items;
	there public.items;
	works constant text[] := array['project', 'code', 'data', 'api', 'model'];
	people constant text[] := array['person', 'organization'];
	allowed boolean;
begin
	if tg_op = 'UPDATE' and (new.from_item <> old.from_item or new.to_item <> old.to_item) then
		perform private.refuse('error.link.types');
	end if;
	if new.from_item = new.to_item then
		perform private.refuse('error.link.self');
	end if;
	select * into here from public.items where id = new.from_item and status = 'published';
	select * into there from public.items where id = new.to_item and status = 'published';
	if here.id is null or there.id is null then
		perform private.refuse('error.item.unknown');
	end if;
	allowed := case new.verb
		when 'needs' then here.type = 'project' and not here.is_missing and there.is_missing
		when 'solves' then here.type = any (works) and not here.is_missing and here.outcome is null and there.is_missing
		when 'follows' then here.type = any (works) and there.type = 'standard'
		when 'maintained_by' then here.type <> all (people) and there.type = any (people)
		when 'uses' then here.type = any (works) and not here.is_missing
			and there.type = any (works) and not there.is_missing
		when 'derived_from' then not there.is_missing and (
			(here.type = any (works) and there.type = any (works))
			or (here.type = 'standard' and there.type = 'standard')
		)
		when 'part_of' then (here.type = any (works) and there.type = any (works))
			or (here.type = 'standard' and there.type = 'standard')
			or (here.type = 'person' and there.type = 'organization')
			or (here.is_missing and there.type = 'build')
	end;
	if not allowed then
		perform private.refuse(case new.verb
			when 'needs' then 'error.link.needs'
			when 'solves' then 'error.solution'
			when 'follows' then 'error.link.follows'
			when 'maintained_by' then 'error.link.maintained_by'
			else 'error.link.types'
		end);
	end if;
	if new.verb = 'solves' and there.outcome is not null then
		perform private.refuse('error.stage.closed');
	end if;
	if there.type = 'build' and new.verb = 'part_of' then
		-- One group build at a time, even when two people add the request at once.
		perform 1 from public.items where id = here.id for update;
		if here.outcome is not null or there.outcome is not null then perform private.refuse('error.stage.closed'); end if;
		if private.build_of(here.id) is not null then perform private.refuse('error.build.taken'); end if;
		if auth.uid() is not null and not private.works_on(there.id) then perform private.refuse('error.build.not_yours'); end if;
	end if;
	new.created_at := now();
	return new;
end
$$;

drop policy "People link their own pages, under their own name" on public.links;
create policy "People link their own pages, under their own name" on public.links for insert to authenticated
	with check (author = (select auth.uid()) and origin = 'declared' and case
		when verb in ('uses', 'needs') then private.may_manage(from_item)
		-- Anyone signed in can point to a solution. The team of the request can take it out.
		when verb = 'solves' then true
		when verb = 'maintained_by' then private.is_maintainer(from_item) or (not private.has_maintainer(from_item)
			and to_item = (select private.my_page())
			and exists (select 1 from public.items i where i.id = links.from_item and i.type <> 'standard'))
		else private.may_edit(from_item)
	end);
create policy "Teams arrange their requests" on public.links for delete to authenticated
	using (verb in ('solves', 'part_of') and private.may_unlink(from_item, verb, to_item));

-- A project that becomes a resource no longer lists what it offers.
create or replace function private.guard_item() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if new.status <> old.status and auth.uid() is not null and not private.is_moderator() then
		perform private.refuse('error.edit.not_yours');
	end if;
	if new.is_missing and not old.is_missing then
		perform private.refuse('error.built.already');
	end if;
	if new.type <> old.type and new.is_missing = old.is_missing then
		if old.is_missing or old.type not in ('project','code','data','api','model')
			or new.type not in ('project','code','data','api','model') then
			perform private.refuse('error.type');
		end if;
		if new.type <> 'project' then
			if new.url is null then perform private.refuse('error.edit.resource_url'); end if;
			if exists (select 1 from public.links where from_item = old.id and verb = 'needs') then
				perform private.refuse('error.edit.needs');
			end if;
			new.offers := '{}';
		end if;
		insert into public.revisions (item_id, author, kind) values (new.id, auth.uid(), 'type_edited');
	end if;
	if old.is_missing and not new.is_missing then
		if new.url is null then perform private.refuse('error.url'); end if;
		if old.outcome is not null then perform private.refuse('error.stage.closed'); end if;
		new.stage := 'live';
	end if;
	new.updated_at := now();
	return new;
end
$$;

create or replace function private.move_stage(item uuid, target text, outcome text, address text) returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.require_account();
	page public.items;
begin
	select * into page from public.items i where i.id = move_stage.item and i.status = 'published' for update;
	if page.id is null then perform private.refuse('error.item.unknown'); end if;
	-- The team of a group build says when a section is done, and opens it again.
	if not (private.leads(item) or private.is_moderator()
		or (page.is_missing and private.may_arrange(item) and (target = 'open' or (target = 'closed' and outcome = 'solved')))) then
		perform private.refuse('error.stage.not_yours');
	end if;
	if not (page.is_missing or page.stage is not null or page.type = 'build') then perform private.refuse('error.stage.changed'); end if;
	if target = 'request' and page.stage = 'build' and page.outcome is null then
		update public.items i set stage = null, updated_at = now() where i.id = page.id;
	elsif target = 'open' and page.outcome is not null then
		update public.items i set outcome = null, moved_url = null, updated_at = now() where i.id = page.id;
	elsif target = 'closed' and page.outcome is null then
		if move_stage.outcome is null or move_stage.outcome not in ('solved', 'moved', 'stopped') then
			perform private.refuse('error.stage.outcome');
		end if;
		if move_stage.outcome = 'moved' and (address is null or address !~ '^https://' or char_length(address) > 500) then
			perform private.refuse('error.url');
		end if;
		update public.items i set outcome = move_stage.outcome,
			moved_url = case when move_stage.outcome = 'moved' then address end, updated_at = now()
		where i.id = page.id;
	else
		perform private.refuse('error.stage.changed');
	end if;
	insert into public.revisions (item_id, author, kind, after, url) values (
		page.id, me, 'stage_changed',
		jsonb_strip_nulls(jsonb_build_object('stage', target, 'outcome', case when target = 'closed' then move_stage.outcome end)),
		case when target = 'closed' and move_stage.outcome = 'moved' then address end
	);
end
$$;

create or replace function private.add_item(item jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	new_id uuid := gen_random_uuid();
	goal text := btrim(regexp_replace(coalesce(item ->> 'goal', ''), '\s+', ' ', 'g'));
begin
	if item ->> 'type' = 'build' and goal = '' then perform private.refuse('error.goal'); end if;
	insert into public.items (id, type, is_missing, url, license, created_by, tags, tag_details, offers)
	values (
		new_id, item ->> 'type', (item ->> 'isMissing')::boolean, item ->> 'url', item ->> 'license', auth.uid(),
		array(select jsonb_array_elements_text(item -> 'tags')), coalesce(item -> 'tagDetails', '[]'),
		array(select jsonb_array_elements_text(item -> 'offers'))
	);
	insert into public.item_texts (item_id, lang, provenance, title, summary, body, already, todo, goal)
	values (new_id, item ->> 'lang', 'original', item ->> 'title', item ->> 'summary',
		coalesce(item ->> 'body', ''), coalesce(item ->> 'already', ''), coalesce(item ->> 'todo', ''), goal);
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

create or replace function public.publish(submission jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	me uuid := private.require_account();
	item uuid := private.add_item(submission -> 'item');
	piece uuid;
	piece_is_missing boolean;
begin
	-- A group build always has someone to look after it.
	if (submission ->> 'maintain')::boolean or submission -> 'item' ->> 'type' = 'build' then
		insert into public.links (from_item, verb, to_item, author)
		values (item, 'maintained_by', private.my_page(), me);
	end if;
	if submission -> 'need' ? 'create' then
		piece := private.add_item(submission -> 'need' -> 'create');
		insert into public.links (from_item, verb, to_item, author) values (item, 'needs', piece, me);
	elsif submission -> 'need' ? 'existing' then
		piece := (submission -> 'need' ->> 'existing')::uuid;
		select i.is_missing into piece_is_missing from public.items i where i.id = piece;
		insert into public.links (from_item, verb, to_item, author)
		values (item, case when piece_is_missing then 'needs' else 'uses' end, piece, me);
	end if;
	if submission ? 'forProject' then
		insert into public.links (from_item, verb, to_item, author)
		values ((submission ->> 'forProject')::uuid, 'needs', item, me);
	end if;
	if submission ? 'forRequest' then
		insert into public.links (from_item, verb, to_item, author)
		values (item, 'solves', (submission ->> 'forRequest')::uuid, me);
	end if;
	if submission ? 'forBuild' then
		insert into public.links (from_item, verb, to_item, author)
		values (item, 'part_of', (submission ->> 'forBuild')::uuid, me);
	end if;
	insert into public.links (from_item, verb, to_item, author)
	select section::uuid, 'part_of', item, me
	from jsonb_array_elements_text(coalesce(submission -> 'sections', '[]')) as section;
	return item;
end
$$;

-- Ticks one task, given its place among the written lines. Every language keeps
-- the same list: a translation that follows its original stays up to date.
create function private.check_task(item uuid, place integer, label text, done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
	mark constant text := '^\s*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]?\]\s*)?';
	source public.item_texts;
	entry public.item_texts;
	lines text[];
	written integer[];
	spot integer;
begin
	perform private.require_account();
	perform 1 from public.items i where i.id = check_task.item and i.is_missing and i.status = 'published' for update;
	if not found then perform private.refuse('error.item.unknown'); end if;
	if not (private.may_edit(item) or private.is_moderator()) then perform private.refuse('error.edit.not_yours'); end if;
	select * into source from public.item_texts t where t.item_id = item and t.provenance = 'original' for update;

	-- Someone may have changed the list since the page was shown.
	if place is null or done is null or not exists (
		select from public.item_texts t cross join lateral (
			select regexp_replace(one, mark, '') as name, row_number() over (order by n) as rank
			from regexp_split_to_table(t.todo, '\r?\n') with ordinality as x (one, n) where btrim(one) <> ''
		) task where t.item_id = check_task.item and task.rank = place and btrim(task.name) = btrim(label)
	) then
		perform private.refuse('error.task.changed');
	end if;

	for entry in select * from public.item_texts t where t.item_id = check_task.item and t.todo <> '' for update loop
		lines := regexp_split_to_array(entry.todo, '\r?\n');
		written := array(select n from generate_subscripts(lines, 1) n where btrim(lines[n]) <> '' order by n);
		-- A translation still to come, or with other lines, follows its original later.
		continue when cardinality(written) < place or (entry.provenance = 'automatic'
			and entry.translated_at is distinct from source.updated_at);
		spot := written[place];
		lines[spot] := case when done then '- [x] ' else '- ' end || regexp_replace(lines[spot], mark, '');
		if char_length(array_to_string(lines, E'\n')) > 2000 then perform private.refuse('error.task.long'); end if;
		if entry.provenance = 'original' then
			update public.item_texts t set todo = array_to_string(lines, E'\n')
			where t.item_id = entry.item_id and t.lang = entry.lang;
		else
			update public.item_texts t set todo = array_to_string(lines, E'\n'), translated_at = now()
			where t.item_id = entry.item_id and t.lang = entry.lang;
		end if;
	end loop;
end
$$;
create function public.check_task(item uuid, place integer, label text, done boolean) returns void
language sql security invoker set search_path = '' as $$ select private.check_task(item, place, label, done) $$;

-- Suggestions written as messages before this file still count.
create or replace function private.solutions(request_id uuid) returns uuid[]
language sql stable security invoker set search_path = '' as $$
	select array(
		select w.id from (
			select l.from_item as id, l.created_at from public.links l where l.to_item = request_id and l.verb = 'solves'
			union all
			select m.solution_id, m.created_at from public.messages m
			where m.item_id = request_id and m.solution_id is not null and m.status = 'published'
				and exists (select from public.message_texts t where t.message_id = m.id and t.provenance = 'original')
		) found join public.items w on w.id = found.id
		where w.status = 'published' and w.outcome is null and not w.is_missing
		group by w.id order by min(found.created_at), w.id
	)
$$;

create or replace function public.my_news(max_results integer default 50) returns setof public.revisions
language sql stable security invoker set search_path = '' as $$
	with mine as (
		select m.item_id as id from public.item_maintainers m where m.profile_id = auth.uid()
		union select i.id from public.items i where i.created_by = auth.uid()
		union select b.id from private.my_builds() as b (id)
	), followed as (
		select m.item_id as id from public.messages m where m.author = auth.uid()
	), needed as (
		select l.to_item as id from public.links l where l.verb = 'needs' and l.from_item in (select id from mine)
	)
	select r.* from public.revisions r
	where auth.uid() is not null and r.author is distinct from auth.uid()
		and (
			(r.kind <> 'created' and (
				r.item_id in (select id from mine) or r.other_item in (select id from mine)
				or (r.kind in ('message_added', 'built', 'stage_changed') and r.item_id in (select id from followed))
				or (r.kind in ('built', 'stage_changed') and r.item_id in (select id from needed))
				or (r.verb = 'solves' and r.other_item in (select id from needed))
			))
			or (r.kind = 'created' and exists (
				select from public.item_communities c
				join public.community_members m on m.community_id = c.community_id
				where c.item_id = r.item_id and m.profile_id = auth.uid() and r.created_at > m.created_at
			))
		)
	order by r.id desc limit least(max_results, 200)
$$;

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
		where l.to_item = i.id and l.verb = 'part_of' and (s.outcome is not null or not s.is_missing)
	) else 0 end as sections_done
from public.items i
left join lateral (
	select b.id as build_id from public.links l join public.items b on b.id = l.to_item
	where l.from_item = i.id and l.verb = 'part_of' and b.type = 'build'
	order by b.outcome is null desc, l.created_at desc limit 1
) part on i.is_missing or i.stage is not null
left join public.page_counts c on c.item_id=i.id
left join public.reactions r on r.item_id=i.id and r.profile_id=(select auth.uid())
left join public.repository_stats g on i.type not in ('person','organization') and g.name=private.github_repository(i.url);

create or replace view public.space_cards with (security_invoker = true) as
select
	c.id, used.uses,
	(
		select coalesce(jsonb_agg(jsonb_build_object('lang', t.lang, 'slug', t.slug, 'name', t.name, 'summary', t.summary)), '[]'::jsonb)
		from public.community_texts t where t.community_id = c.id
	) as texts,
	(select count(*) from public.community_members m where m.community_id = c.id) as members,
	private.can_delete_space(c.id) as can_delete,
	used.efforts,
	private.may_manage_space(c.id) as can_manage,
	private.may_name_admins(c.id) as can_name,
	(select b.version from private.space_backdrops b where b.community_id = c.id) as backdrop
from public.communities c
cross join lateral (
	select count(*) as uses, count(*) filter (where i.is_missing or i.stage is not null or i.type = 'build') as efforts
	from public.item_communities u join public.items i on i.id = u.item_id where u.community_id = c.id
) used
where used.uses > 0 or private.can_delete_space(c.id);

revoke all on function private.build_of(uuid), private.works_on(uuid), private.may_arrange(uuid), private.may_unlink(uuid,text,uuid),
	private.my_builds(), private.check_task(uuid,integer,text,boolean), public.check_task(uuid,integer,text,boolean) from public, anon;
grant execute on function private.build_of(uuid), private.works_on(uuid), private.may_arrange(uuid), private.may_unlink(uuid,text,uuid),
	private.my_builds(), private.check_task(uuid,integer,text,boolean), public.check_task(uuid,integer,text,boolean) to authenticated;
-- The cards are read without an account too.
grant execute on function private.works_on(uuid), private.may_arrange(uuid) to anon;
