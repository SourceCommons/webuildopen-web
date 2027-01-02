-- A confirmed suggestion belongs to its public discussion message. It never
-- declares a need on behalf of another project's team.
alter table public.messages add column solution_id uuid references public.items(id) on delete set null;
create index suggested_work on public.messages(solution_id) where solution_id is not null;
grant insert(solution_id) on public.messages to authenticated;

create function private.guard_solution() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	perform 1 from public.items r, public.items w
	where r.id = new.item_id and r.is_missing and r.outcome is null and r.status = 'published'
		and w.id = new.solution_id and not w.is_missing and w.outcome is null and w.status = 'published'
		and w.type in ('project','code','data','api','model') and new.parent_id is null
	for share of r, w;
	if not found then perform private.refuse('error.solution'); end if;
	return new;
end
$$;
revoke all on function private.guard_solution() from public;
create trigger guard_solution before insert on public.messages for each row
	when (new.solution_id is not null) execute function private.guard_solution();

create function public.add_solution(item uuid, solution uuid, lang text, body text) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	new_id uuid := gen_random_uuid();
begin
	insert into public.messages (id, item_id, author, solution_id)
	values (new_id, item, private.require_account(), solution);
	insert into public.message_texts (message_id, lang, provenance, body)
	values (new_id, add_solution.lang, 'original', add_solution.body);
	return new_id;
end
$$;
revoke all on function public.add_solution(uuid,uuid,text,text) from public, anon;
grant execute on function public.add_solution(uuid,uuid,text,text) to authenticated;

create function private.solutions(request_id uuid) returns uuid[]
language sql stable security invoker set search_path = '' as $$
	select array(
		select distinct w.id from public.messages m join public.items w on w.id = m.solution_id
		where m.item_id = request_id and m.status = 'published' and w.status = 'published'
			and w.outcome is null and not w.is_missing
			and exists (select from public.message_texts t where t.message_id = m.id and t.provenance = 'original')
		order by w.id
	)
$$;
revoke all on function private.solutions(uuid) from public;
grant execute on function private.solutions(uuid) to anon, authenticated;

create or replace function private.open_build(item uuid, lang text, goal text) returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.require_account();
	page public.items;
	wanted text := btrim(regexp_replace(open_build.goal, '\s+', ' ', 'g'));
	written text;
begin
	select * into page from public.items i where i.id = open_build.item and i.status = 'published' for update;
	if page.id is null then perform private.refuse('error.item.unknown'); end if;
	if not page.is_missing or page.stage is not null then perform private.refuse('error.stage.changed'); end if;
	if page.outcome is not null then perform private.refuse('error.stage.closed'); end if;
	if not (private.leads(item) or private.is_moderator() or (not private.has_maintainer(item) and exists (
		select from public.links l where l.to_item = open_build.item and l.verb = 'needs' and private.is_maintainer(l.from_item)
	))) then
		perform private.refuse('error.stage.not_yours');
	end if;
	if not private.is_moderator() and (
		select count(*) from (
			select l.from_item from public.links l join public.items p on p.id = l.from_item
			where l.to_item = open_build.item and l.verb = 'needs' and p.status = 'published' and p.outcome is null
			union
			select unnest(private.solutions(open_build.item))
		) works
	) < 2 then
		perform private.refuse('error.stage.projects');
	end if;
	if coalesce(char_length(wanted), 0) not between 1 and 200 then perform private.refuse('error.goal'); end if;

	if not private.has_maintainer(item) then
		insert into public.links (from_item, verb, to_item, author) values (item, 'maintained_by', private.my_page(), me);
		insert into private.team (page, person, role, visible)
		select page.id, p.id, 'maintainer', false from public.profiles p where p.id = page.created_by and p.id <> me
		on conflict do nothing;
		insert into public.links (from_item, verb, to_item, author)
		select page.id, 'maintained_by', p.item_id, me from public.profiles p where p.id = page.created_by and p.id <> me;
	end if;
	update public.items i set stage = 'build', updated_at = now() where i.id = page.id;
	update public.item_texts t set goal = wanted
	where t.item_id = page.id and t.lang = open_build.lang and t.provenance <> 'pending' returning t.lang into written;
	if written is null then
		update public.item_texts t set goal = wanted
		where t.item_id = page.id and t.provenance = 'original' returning t.lang into written;
	end if;
	-- One line in the history for both changes.
	delete from public.revisions r where r.id = (
		select max(x.id) from public.revisions x where x.item_id = page.id and x.author = me and x.kind = 'text_edited'
			and x.created_at = now()
	);
	insert into public.revisions (item_id, author, kind, lang, after)
	values (page.id, me, 'stage_changed', written, jsonb_build_object('stage', 'build', 'goal', wanted));
end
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
	i.stage, i.outcome, i.moved_url, i.tags, i.tag_details,
	case when i.is_missing then private.solutions(i.id) else array[]::uuid[] end as solutions
from public.items i
left join public.page_counts c on c.item_id=i.id
left join public.reactions r on r.item_id=i.id and r.profile_id=(select auth.uid())
left join public.repository_stats g on i.type not in ('person','organization') and g.name=private.github_repository(i.url);
