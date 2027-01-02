-- Keep the original writing limits. A translation may take twice as much room.
alter table public.item_texts drop constraint item_texts_title_check,
	add constraint item_texts_title_check check (char_length(title) <= case when provenance='original' then 80 else 160 end);
alter table public.item_texts drop constraint item_texts_summary_check,
	add constraint item_texts_summary_check check (char_length(summary) <= case when provenance='original' then 320 else 640 end);
alter table public.item_texts drop constraint item_texts_goal_check,
	add constraint item_texts_goal_check check (char_length(goal) <= case when provenance='original' then 200 else 400 end);
alter table public.item_texts drop constraint item_texts_body_check,
	add constraint item_texts_body_check check (char_length(body) <= case when provenance='original' then 4000 else 8000 end);
alter table public.item_texts drop constraint item_texts_todo_check,
	add constraint item_texts_todo_check check (char_length(todo) <= case when provenance='original' then 2000 else 4000 end);
alter table public.item_texts drop constraint item_texts_already_check,
	add constraint item_texts_already_check check (char_length(already) <= case when provenance='original' then 2000 else 4000 end);

alter table public.message_texts drop constraint message_texts_body_check,
	add constraint message_texts_body_check check (char_length(body) between 1 and case when provenance='original' then 2000 else 4000 end);

create or replace function private.waiting_translations(me uuid)
returns table (kind text, target uuid, lang text, source_lang text, source_at timestamptz, fields jsonb)
language sql stable security definer set search_path = '' as $$
	select 'item', i.id, t.lang::text, o.lang::text, o.updated_at, private.text_fields(o)
	from public.items i
	join public.item_texts o on o.item_id = i.id and o.provenance = 'original' and o.title <> ''
	join public.item_texts t on t.item_id = i.id and t.lang in ('fr', 'en') and t.lang <> o.lang
	where i.status = 'published'
		and (t.provenance = 'pending' or (t.provenance = 'automatic' and t.translated_at is distinct from o.updated_at))
		and private.may_edit(i.id)
		and (i.created_by = me or o.updated_by = me or private.is_maintainer(i.id))
	union all
	-- A human translation of the page may predate its first tasks. Fill only a missing list.
	select 'tasks', i.id, t.lang::text, o.lang::text, o.updated_at, jsonb_build_object('todo',o.todo)
	from public.items i
	join public.item_texts o on o.item_id=i.id and o.provenance='original' and o.todo<>''
	join public.item_texts t on t.item_id=i.id and t.lang in ('fr','en') and t.provenance='reviewed' and t.todo=''
	where i.status='published' and i.is_missing and private.may_edit(i.id)
		and (i.created_by=me or o.updated_by=me or private.is_maintainer(i.id))
	union all
	select 'message', m.id, site.lang, o.lang::text, coalesce(o.edited_at, m.created_at), jsonb_build_object('text', o.body)
	from public.messages m
	join public.message_texts o on o.message_id = m.id and o.provenance = 'original'
	cross join unnest(array['fr', 'en']) as site (lang)
	where m.author = me and m.status = 'published' and site.lang <> o.lang
		and not exists (select 1 from public.message_texts x where x.message_id = m.id and x.lang = site.lang)
	union all
	select 'direct', d.id, site.lang, d.lang::text, coalesce(d.edited_at, d.created_at), jsonb_build_object('text', d.body)
	from public.direct_messages d
	cross join unnest(array['fr', 'en']) as site (lang)
	where d.sender = me and me = auth.uid() and site.lang <> d.lang and not (d.translations ? site.lang)
	union all
	select 'space', private.space_target(c.id), t.lang::text, c.lang::text, c.created_at, jsonb_build_object('name', t.name)
	from public.communities c
	join public.community_texts t on t.community_id = c.id and t.is_pending
	where c.created_by = me and exists (select 1 from public.item_communities u where u.community_id = c.id)
	order by 5 desc
$$;

create or replace function private.save_translation(kind text, target uuid, lang text, source_at timestamp with time zone, fields jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
	run bigint;
	named text := btrim(left(btrim(fields ->> 'name'), 40));
begin
	if kind = 'message' then
		perform 1 from public.message_texts t join public.messages m on m.id = t.message_id
		where t.message_id = target and t.provenance = 'original' and m.author = auth.uid() for update of t;
	end if;
	select r.id into run from private.translation_runs r
	where r.profile_id = auth.uid() and r.target = save_translation.target
		and r.lang = save_translation.lang and r.done_at is null
	order by r.id desc limit 1;
	if run is null or not exists (
		select 1 from private.waiting_translations(auth.uid()) w
		where w.kind = save_translation.kind and w.target = save_translation.target
			and w.lang = save_translation.lang and w.source_at = save_translation.source_at
	) then
		return false;
	end if;
	if kind = 'tasks' then
		update public.item_texts t set todo=fields->>'todo', translated_at=clock_timestamp()
		where t.item_id=save_translation.target and t.lang=save_translation.lang and t.provenance='reviewed' and t.todo=''
			and char_length(fields->>'todo') between 1 and 4000 and exists (
				select from public.item_texts o where o.item_id=t.item_id and o.provenance='original'
					and o.updated_at=save_translation.source_at
					and cardinality(private.task_labels(o.todo))=cardinality(private.task_labels(fields->>'todo'))
			);
		if not found then return false; end if;
	elsif kind = 'item' then
		update public.item_texts t set
			title = fields ->> 'title', summary = fields ->> 'summary', body = fields ->> 'body',
			already = fields ->> 'already', todo = fields ->> 'todo', goal = coalesce(fields ->> 'goal', ''),
			provenance = 'automatic', translated_at = save_translation.source_at
		-- Asked again here: someone may be saving their own version right now.
		where t.item_id = save_translation.target and t.lang = save_translation.lang
			and t.provenance in ('pending', 'automatic');
		if not found then
			return false;
		end if;
	elsif kind = 'space' then
		-- Only the name follows the language: the address stays the same everywhere.
		-- A name that means another space, or that nobody could type, is left as it was.
		perform pg_advisory_xact_lock(hashtextextended('space/' || private.slugify(named), 0));
		update public.community_texts t set is_pending = false, name = case
			when private.slugify(named) = '' or named ~ '[,;#]' or private.slugify(named) = any (private.reserved_spaces())
				or exists (
					select 1 from public.community_texts x where x.community_id <> t.community_id
						and private.slugify(named) in (x.community_id, x.slug, private.slugify(x.name))
				) then t.name
			else named
		end
		where private.space_target(t.community_id) = save_translation.target and t.lang = save_translation.lang
			and t.is_pending;
		if not found then
			return false;
		end if;
	elsif kind = 'direct' then
		if coalesce(char_length(fields ->> 'text'), 0) not between 1 and 4000 then return false; end if;
		update public.direct_messages d set translations = d.translations ||
			jsonb_build_object(save_translation.lang, fields ->> 'text')
		where d.id = target and d.sender = auth.uid() and coalesce(d.edited_at, d.created_at) = source_at;
		if not found then return false; end if;
		-- Keep only quota accounting outside the private conversation.
		fields := null;
	elsif kind = 'message' then
		insert into public.message_texts (message_id, lang, provenance, body)
		values (save_translation.target, save_translation.lang, 'automatic', fields ->> 'text')
		on conflict do nothing;
	end if;
	update private.translation_runs set done_at = clock_timestamp(), result = fields where id = run;
	return true;
end
$$;

create or replace function private.check_task(item uuid, place integer, label text, done boolean) returns void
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
		if char_length(array_to_string(lines, E'\n')) > (case when entry.provenance='original' then 2000 else 4000 end) then perform private.refuse('error.task.long'); end if;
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
-- A contribution paragraph does not start a task thread. Preserve old records and their discussions.
alter policy visible_tasks on public.request_tasks using (place is not null and exists (
	select from public.items i where i.id=item_id and i.status='published' and i.is_missing
));
create or replace function private.update_tasks() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if (tg_op='INSERT' or old.todo is distinct from new.todo) and
		exists (select from public.items where id=new.item_id and is_missing) and
		(new.provenance='original' or (new.provenance='reviewed' and
		cardinality(private.task_labels(new.todo)) > (select count(*) from public.request_tasks where item_id=new.item_id and place is not null))) then
		perform private.sync_tasks(new.item_id,old.todo,new.todo);
	end if;
	return new;
end
$$;
select private.sync_tasks(t.item_id, o.todo, t.todo) from public.item_texts t
join public.item_texts o on o.item_id=t.item_id and o.provenance='original'
join public.items i on i.id=t.item_id and i.is_missing
where t.provenance='reviewed' and cardinality(private.task_labels(t.todo)) > cardinality(private.task_labels(o.todo));

-- Count distinct solutions across sections with the same visibility as on the page.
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

-- The Data API can only read these tables through the projections below.
create table private.expert_settings (
	build_id uuid primary key references public.items on delete cascade,
	config jsonb not null
);
create table private.opinions (
	id uuid primary key default gen_random_uuid(),
	build_id uuid not null references public.items on delete cascade,
	author uuid not null references public.profiles on delete cascade,
	created_at timestamptz not null default now(),
	name text not null check (char_length(btrim(name)) between 1 and 80),
	organization text not null check (char_length(organization) <= 120),
	confirmed_email text,
	proof text not null,
	verified boolean not null,
	questions jsonb not null,
	answers jsonb not null,
	picture text,
	state text not null check (state in ('pending','published','rejected')),
	reviewer uuid references public.profiles on delete set null,
	reviewed_at timestamptz
);
create index opinions_by_build on private.opinions(build_id, state, created_at desc);
create index opinions_by_author on private.opinions(author, created_at);
alter table private.expert_settings enable row level security;
alter table private.opinions enable row level security;
revoke all on private.expert_settings, private.opinions from public, anon, authenticated;

create function private.account_directory() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
	if not private.is_superadmin() then perform private.refuse('error.edit.not_yours'); end if;
	return (select coalesce(jsonb_agg(jsonb_build_object(
		'id',u.id,'page',p.item_id,'name',p.display_name,'email',u.email,'verified',u.email_confirmed_at is not null
	) order by p.display_name, u.id),'[]') from auth.users u join public.profiles p on p.id=u.id where u.deleted_at is null);
end
$$;

create function private.expert_config(work uuid) returns jsonb
language sql stable set search_path = '' as $$
	select coalesce((select config from private.expert_settings where build_id=work),
	'{"version":"00000000-0000-4000-8000-000000000001","open":true,"criteria":"","publish":false,
	  "targets":{"github":"","x":"","email":""},
	  "questions":[{"id":"00000000-0000-4000-8000-000000000001","label":"","type":"text","rows":[],"options":[],
	    "required":true,"show":true,"card":true,"team":false,"stats":false}]}'::jsonb)
$$;

-- Provider data comes from Auth, never from an editable profile or the posted handle.
create function private.expert_identity() returns jsonb
language sql stable set search_path = '' as $$
	with linked as (
		select provider, lower(coalesce(identity_data->>'user_name',identity_data->>'preferred_username',identity_data->>'screen_name')) handle
		from auth.identities where user_id=auth.uid() and provider in ('github','x','twitter')
	)
	select jsonb_build_object('email',coalesce((select lower(email) from auth.users
		where id=auth.uid() and email_confirmed_at is not null and deleted_at is null),''),
		'github',coalesce((select handle from linked where provider='github' and handle ~ '^[a-z0-9-]{1,39}$' limit 1),''),
		'x',coalesce((select handle from linked where provider in ('x','twitter') and handle ~ '^[a-z0-9_]{1,15}$' limit 1),''))
$$;

create function private.can_answer(config jsonb, person jsonb) returns boolean
language sql immutable set search_path = '' as $$
	select config->'open' = 'true' or exists (
		select from jsonb_each_text(person) where value <> '' and config->'targets'->>key=value
	)
$$;

create function private.save_expert_settings(build uuid, config jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
	q jsonb;
	n int;
	r int;
begin
	perform 1 from public.items where id=build and type='build' and status='published' for update;
	if not found or private.active_profile() is null or not private.may_manage(build) then
		perform private.refuse('error.edit.not_yours');
	end if;
	if config->>'version' is distinct from private.expert_config(build)->>'version' then perform private.refuse('expert.changed'); end if;
	if not coalesce(octet_length(config::text)<=64000 and jsonb_typeof(config->'questions')='array'
		and jsonb_array_length(config->'questions') between 1 and 24
		and (select count(distinct x->>'id') from jsonb_array_elements(config->'questions') x)=jsonb_array_length(config->'questions')
		and jsonb_typeof(config->'criteria')='string' and char_length(config->>'criteria')<=1500
		and jsonb_typeof(config->'publish')='boolean' and jsonb_typeof(config->'open')='boolean'
		and config->'targets'->>'github' ~ '^[a-z0-9-]{0,39}$' and config->'targets'->>'x' ~ '^[a-z0-9_]{0,15}$'
		and jsonb_typeof(config->'targets'->'email')='string' and char_length(config->'targets'->>'email')<=254
		and (config->'open'='true' or exists (select from jsonb_each_text(config->'targets')
			where key in ('email','github','x') and value<>'')),false)
		then perform private.refuse('expert.question_error'); end if;
	for q in select value from jsonb_array_elements(config->'questions') loop
		n := jsonb_array_length(q->'options');
		r := jsonb_array_length(q->'rows');
		if not coalesce(q->>'id' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
			and jsonb_typeof(q->'label')='string' and char_length(q->>'label')<=300
			and (btrim(q->>'label')<>'' or q->>'id'='00000000-0000-4000-8000-000000000001')
			and not exists (select from unnest(array['card','show','required','team','stats']) flag
				where jsonb_typeof(q->flag) is distinct from 'boolean')
			and n between 0 and 20 and r between 0 and 20
			and not exists (select from jsonb_array_elements((q->'options')||(q->'rows')) v
				where jsonb_typeof(v)<>'string' or char_length(btrim(v#>>'{}')) not between 1 and 120)
			and n=(select count(distinct v) from jsonb_array_elements(q->'options') v)
			and r=(select count(distinct v) from jsonb_array_elements(q->'rows') v)
			and case q->>'type'
				when 'text' then r=0 and n=0 and q->'stats'='false'
				when 'stars' then n=0
				when 'matrix' then r>0 and n>=2
				when 'scale' then r=0 and n=2
				else q->>'type' in ('single','multiple','rank') and r=0 and n>=2 end,false)
			then perform private.refuse('expert.question_error'); end if;
	end loop;
	insert into private.expert_settings values (build,jsonb_set(config,'{version}',to_jsonb(gen_random_uuid())))
		on conflict (build_id) do update set config=excluded.config;
end
$$;

create function private.valid_answers(questions jsonb, answers jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
	q jsonb;
	a jsonb;
	n int;
	kind text;
begin
	if jsonb_typeof(answers) is distinct from 'object' or answers='{}' or octet_length(answers::text)>64000 then return false; end if;
	for q in select value from jsonb_array_elements(questions) loop
		a := answers->(q->>'id');
		if a is null and q->'required'='false' then continue; end if;
		if jsonb_typeof(a) is distinct from 'array' then return false; end if;
		kind := q->>'type';
		n := jsonb_array_length(a);
		if n=0 or n <> (case when kind in ('stars','matrix') then greatest(1,jsonb_array_length(q->'rows'))
			when kind='rank' then jsonb_array_length(q->'options') when kind='multiple' then n else 1 end)
			or (kind in ('rank','multiple') and n<>(select count(distinct v) from jsonb_array_elements(a) v))
			or exists (select from jsonb_array_elements(a) v where jsonb_typeof(v)<>'string')
			or exists (select from jsonb_array_elements_text(a) v where not case kind
				when 'text' then char_length(btrim(v)) between 1 and 4000
				when 'stars' then v ~ '^[1-5]$'
				when 'scale' then v ~ '^([0-9]|10)$'
				when 'rank' then v in (select generate_series(1,n)::text)
				else (q->'options') ? v end) then return false;
		end if;
		answers := answers - (q->>'id');
	end loop;
	return answers='{}';
end
$$;

create function private.submit_opinion(build uuid, entry jsonb, picture text) returns text
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.active_profile();
	cfg jsonb;
	person jsonb := private.expert_identity();
	org text := btrim(coalesce(entry->>'organization',''));
	proof text := coalesce(entry->>'proof','');
	mail text;
	verified boolean;
	result text;
begin
	perform 1 from public.items where id=build and type='build' and status='published' and outcome is null for share;
	if not found or me is null then perform private.refuse('expert.restricted'); end if;
	cfg := private.expert_config(build);
	if entry->>'version' is distinct from cfg->>'version' then perform private.refuse('expert.changed'); end if;
	if not private.can_answer(cfg,person) then perform private.refuse('expert.restricted'); end if;
	if (select count(*) from private.opinions where author=me and created_at>now()-interval '1 minute')>=5
		then perform private.refuse('error.too_fast'); end if;
	if not private.valid_answers(cfg->'questions',entry->'answers') then perform private.refuse('expert.answer_error'); end if;
	if picture is not null and (length(picture)>400000 or picture !~ '^UklGR[A-Za-z0-9+/]+={0,2}$'
		or substring(decode(picture,'base64') from 9 for 4) <> 'WEBP'::bytea) then perform private.refuse('error.photo'); end if;
	if org<>'' then
		mail := nullif(person->>'email','');
		if mail is null or mail is distinct from entry->>'email' or private.is_shared_mailbox(split_part(mail,'@',2))
			then perform private.refuse('expert.verify_error'); end if;
		proof := '';
		verified := true;
	else
		if proof !~ '^https://[^/[:space:]@]+[.][^/[:space:]@]+(/[^[:space:]]*)?$' or length(proof)>300
			then perform private.refuse('expert.identity_error'); end if;
		verified := ((person->>'github')<>'' and proof='https://github.com/'||(person->>'github'))
			or ((person->>'x')<>'' and proof='https://x.com/'||(person->>'x'));
	end if;
	result := case when cfg->'open'='true' or org<>'' then 'pending' else 'published' end;
	insert into private.opinions(build_id,author,name,organization,confirmed_email,proof,verified,questions,answers,picture,state)
	values (build,me,btrim(entry->>'name'),org,mail,proof,verified,cfg->'questions',entry->'answers',picture,result);
	return result;
end
$$;

create function private.review_opinion(build uuid, entry uuid, decision text, affiliation boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
	o private.opinions;
begin
	if private.active_profile() is null or not private.may_manage(build) or decision not in ('published','rejected')
		then perform private.refuse('error.edit.not_yours'); end if;
	select * into o from private.opinions where id=entry and build_id=build for update;
	if not found or o.state='rejected' or o.state=decision then perform private.refuse('expert.changed'); end if;
	if decision='published' and o.organization<>'' and (affiliation is not true or o.confirmed_email is null
		or not exists (select from auth.users where id=o.author and lower(email)=o.confirmed_email and email_confirmed_at is not null))
		then perform private.refuse('expert.affiliation_error'); end if;
	update private.opinions set state=decision,reviewer=auth.uid(),reviewed_at=now() where id=entry;
end
$$;

-- Project answers before leaving the database. Statistics never return an author's identity.
create function private.expert_page(build uuid, mode text) returns jsonb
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
			select q->>'id' id, case when q->>'type'='multiple' then 0 else pos-1 end as row, answer as value, count(*) as count
			from private.opinions o cross join lateral jsonb_array_elements(o.questions) q
			join jsonb_array_elements(cfg->'questions') c on c->>'id'=q->>'id'
			cross join lateral jsonb_array_elements_text(o.answers->(q->>'id')) with ordinality a(answer,pos)
			where o.build_id=build and o.state='published' and q->'stats'='true' and c->'stats'='true'
				and (member or (q->'team'='false' and c->'team'='false'))
				and q->'type'=c->'type' and q->'rows'=c->'rows' and q->'options'=c->'options'
			group by 1,2,3
		) bins;
	end if;
	if not manage then
		cfg := jsonb_set(cfg,'{targets}',blank);
		if not member and (mode<>'write' or not allowed) then
			cfg := jsonb_set(cfg,'{questions}',coalesce((select jsonb_agg(q) from jsonb_array_elements(cfg->'questions') q where q->'team'='false'),'[]'));
		end if;
	end if;
	return jsonb_build_object('settings',cfg,'allowed',allowed,'identity',case when mode='write' and private.active_profile() is not null then person else blank end,
		'opinions',entries,'totals',totals);
end
$$;

create function private.expert_photo(entry uuid) returns text
language sql stable security definer set search_path = '' as $$
	select o.picture from private.opinions o join public.items i on i.id=o.build_id
	where o.id=entry and i.status='published' and (o.state='published' or
		(o.state='pending' and private.active_profile() is not null and private.may_manage(o.build_id)))
$$;

revoke all on function private.expert_config(uuid), private.expert_identity(), private.can_answer(jsonb,jsonb),
	private.valid_answers(jsonb,jsonb) from public, anon, authenticated;

create function public.account_directory() returns jsonb
language sql security invoker set search_path = '' as $$ select private.account_directory() $$;
revoke all on function private.account_directory(), public.account_directory() from public, anon, authenticated;
grant execute on function private.account_directory(), public.account_directory() to authenticated;

create function public.expert_page(build uuid, mode text) returns jsonb
language sql security invoker set search_path = '' as $$ select private.expert_page(build, mode) $$;
revoke all on function private.expert_page(uuid, text), public.expert_page(uuid, text) from public, anon, authenticated;
grant execute on function private.expert_page(uuid, text), public.expert_page(uuid, text) to anon, authenticated;

create function public.expert_photo(entry uuid) returns text
language sql security invoker set search_path = '' as $$ select private.expert_photo(entry) $$;
revoke all on function private.expert_photo(uuid), public.expert_photo(uuid) from public, anon, authenticated;
grant execute on function private.expert_photo(uuid), public.expert_photo(uuid) to anon, authenticated;

create function public.save_expert_settings(build uuid, config jsonb) returns void
language sql security invoker set search_path = '' as $$ select private.save_expert_settings(build, config) $$;
revoke all on function private.save_expert_settings(uuid, jsonb), public.save_expert_settings(uuid, jsonb) from public, anon, authenticated;
grant execute on function private.save_expert_settings(uuid, jsonb), public.save_expert_settings(uuid, jsonb) to authenticated;

create function public.submit_opinion(build uuid, entry jsonb, picture text) returns text
language sql security invoker set search_path = '' as $$ select private.submit_opinion(build, entry, picture) $$;
revoke all on function private.submit_opinion(uuid, jsonb, text), public.submit_opinion(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function private.submit_opinion(uuid, jsonb, text), public.submit_opinion(uuid, jsonb, text) to authenticated;

create function public.review_opinion(build uuid, entry uuid, decision text, affiliation boolean) returns void
language sql security invoker set search_path = '' as $$ select private.review_opinion(build, entry, decision, affiliation) $$;
revoke all on function private.review_opinion(uuid, uuid, text, boolean), public.review_opinion(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function private.review_opinion(uuid, uuid, text, boolean), public.review_opinion(uuid, uuid, text, boolean) to authenticated;
