-- A published contribution qualifies its author. Never publish the link to the account.
create table private.expert_fields (
	person uuid not null references public.profiles(id) on delete cascade,
	fr text not null,
	en text not null,
	primary key (person,fr)
);
alter table private.expert_fields enable row level security;
revoke all on private.expert_fields from public, anon, authenticated;

create function private.fields_for(person_id uuid) returns jsonb
language sql stable set search_path = '' as $$
	select coalesce(jsonb_agg(jsonb_build_object('fr',f.fr,'en',f.en) order by f.fr),'[]')
	from private.expert_fields f where f.person=person_id
$$;
revoke all on function private.fields_for(uuid) from public, anon, authenticated;

-- A null result means no badge. An empty list means a verified expert with no fields assigned yet.
create function private.expert_badges(profile_page uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
	select private.fields_for(p.id) from public.profiles p
	where p.item_id=profile_page and private.verified(p.item_id) and exists (
		select from private.opinions o join public.items b on b.id=o.build_id
		where o.author=p.id and o.state='published' and b.type='build' and b.status='published'
	)
$$;

create function private.expert_call_open(work uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists(select from public.items i where i.id=work and i.type='build' and i.status='published'
		and i.outcome is null and private.expert_config(work)->'open'='true')
$$;
revoke all on function private.expert_badges(uuid), private.expert_call_open(uuid) from public, anon, authenticated;
grant execute on function private.expert_badges(uuid), private.expert_call_open(uuid) to anon, authenticated;

create function private.change_expertise(person_id uuid, french text, english text, removing boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
	page_id uuid;
begin
	if not private.is_superadmin() then perform private.refuse('error.edit.not_yours'); end if;
	select item_id into page_id from public.profiles where id=person_id for update;
	if not found then perform private.refuse('error.choice'); end if;
	if removing then
		delete from private.expert_fields where person=person_id and fr=french and en=english;
		return;
	end if;
	if private.expert_badges(page_id) is null then perform private.refuse('error.edit.not_yours'); end if;
	french := btrim(regexp_replace(french,'[[:space:]]+',' ','g'));
	english := btrim(regexp_replace(english,'[[:space:]]+',' ','g'));
	if removing is null or french is null or english is null or char_length(french) not between 1 and 60
		or char_length(english) not between 1 and 60 or french ~ '[[:cntrl:]]' or english ~ '[[:cntrl:]]'
		or exists(select from private.expert_fields where person=person_id and (lower(fr)=lower(french) or lower(en)=lower(english)))
		or (select count(*) from private.expert_fields where person=person_id)>=12
		then perform private.refuse('expert.field_error'); end if;
	insert into private.expert_fields values(person_id,french,english);
end
$$;

create function public.change_expertise(person_id uuid, french text, english text, removing boolean) returns void
language sql security invoker set search_path = '' as $$ select private.change_expertise(person_id,french,english,removing) $$;
revoke all on function private.change_expertise(uuid,text,text,boolean),public.change_expertise(uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function private.change_expertise(uuid,text,text,boolean),public.change_expertise(uuid,text,text,boolean) to authenticated;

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
	case when i.is_missing then private.solutions(i.id)
		when i.type = 'build' then array(
			select distinct solution from public.links l cross join lateral unnest(private.solutions(l.from_item)) solution
			where l.to_item = i.id and l.verb = 'part_of'
		) else array[]::uuid[] end as solutions,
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
		where l.to_item = i.id and l.verb = 'part_of' and s.outcome in ('stopped','moved')
	) else 0 end as sections_closed,
	case when i.type='person' then private.expert_badges(i.id) end as expertise,
	case when i.type='build' then private.expert_call_open(i.id) else false end as open_call
from public.items i
left join lateral (
	select b.id as build_id from public.links l join public.items b on b.id = l.to_item
	where l.from_item = i.id and l.verb = 'part_of' and b.type = 'build'
	order by b.outcome is null desc, l.created_at desc limit 1
) part on i.is_missing or i.stage is not null
left join public.page_counts c on c.item_id=i.id
left join public.reactions r on r.item_id=i.id and r.profile_id=(select auth.uid())
left join public.repository_stats g on i.type not in ('person','organization') and g.name=private.github_repository(i.url);

create or replace function private.account_directory() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
	if not private.is_superadmin() then perform private.refuse('error.edit.not_yours'); end if;
	return (select coalesce(jsonb_agg(jsonb_build_object(
		'fields',private.fields_for(u.id),'id',u.id,'page',p.item_id,'name',p.display_name,'email',u.email,'verified',u.email_confirmed_at is not null
	) order by p.display_name, u.id),'[]') from auth.users u join public.profiles p on p.id=u.id where u.deleted_at is null);
end
$$;

create or replace function private.expert_page(build uuid, mode text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
	cfg jsonb := private.expert_config(build);
	person jsonb := private.expert_identity();
	blank jsonb := '{"github":"","x":"","email":""}';
	manager boolean := private.active_profile() is not null and private.may_manage(build);
	member boolean := manager or (private.active_profile() is not null and private.is_on_team(build,auth.uid()));
	manage boolean := mode='manage';
	allowed boolean;
	entries jsonb := '[]';
	totals jsonb := '[]';
begin
	select outcome is null and private.can_answer(cfg,person) into allowed
	from public.items where id=build and type='build' and status='published';
	if not found or mode is null or mode not in ('manage','public','stats','write') or (manage and not manager)
		then perform private.refuse('error.edit.not_yours'); end if;
	if mode in ('manage','public') then
		select coalesce(jsonb_agg(jsonb_build_object(
			'accountVerified', private.verified((select p.item_id from public.profiles p where p.id=o.author)),
			'id',o.id,'name',o.name,'organization',o.organization,'proof',o.proof,'verified',o.verified,
			'state',o.state,'photo',o.picture is not null,
			'questions',case when manage then o.questions else coalesce(shown.questions,'[]') end,
			'answers',case when manage then o.answers else coalesce(shown.answers,'{}') end
		) || case when manage then jsonb_build_object('email',coalesce(o.confirmed_email,'')) else '{}' end
		order by o.created_at desc),'[]') into entries
		from private.opinions o left join lateral (
			select jsonb_agg(q || jsonb_build_object('card',c->'card') order by pos) questions,
				jsonb_object_agg(q->>'id',o.answers->(q->>'id')) answers
			from jsonb_array_elements(o.questions) with ordinality original(q,pos)
			join jsonb_array_elements(cfg->'questions') c on c->>'id'=q->>'id'
			where q->'show'='true' and c->'show'='true' and o.answers ? (q->>'id')
				and (member or (q->'team'='false' and c->'team'='false'))
		) shown on true where o.build_id=build and (o.state='published' or (manage and o.state='pending'));
	end if;
	if manage or (mode='stats' and cfg->'publish'='true') then
		select coalesce(jsonb_agg(to_jsonb(bins)),'[]') into totals from (
			select q->>'id' id, case when q->>'type'='multiple' then 0 else pos-1 end as row, case when q->'other'='true' and answer like '~other:%' then '~other:' else answer end as value,
				count(distinct o.id) as count
			from private.opinions o cross join lateral jsonb_array_elements(o.questions) q
			join jsonb_array_elements(cfg->'questions') c on c->>'id'=q->>'id'
			cross join lateral jsonb_array_elements_text(o.answers->(q->>'id')) with ordinality a(answer,pos)
			where o.build_id=build and o.state='published' and q->'stats'='true' and c->'stats'='true'
				and (member or (q->'team'='false' and c->'team'='false'))
				and coalesce(q->'other','false')=coalesce(c->'other','false')
				and q->'type'=c->'type' and q->'rows'=c->'rows' and q->'options'=c->'options'
			group by 1,2,3
		) bins;
	end if;
	if not manage then
		cfg := jsonb_set(cfg,'{targets}',blank);
		if mode<>'write' or not allowed then
			cfg := jsonb_set(cfg,'{questions}',coalesce((select jsonb_agg(q - 'rules' - 'any' order by pos)
				from jsonb_array_elements(cfg->'questions') with ordinality a(q,pos) where member or q->'team'='false'),'[]'));
		end if;
	end if;
	return jsonb_build_object('settings',cfg,'allowed',allowed,'identity',case when mode='write' and private.active_profile() is not null then person else blank end,
		'opinions',entries,'totals',totals);
end
$$;
