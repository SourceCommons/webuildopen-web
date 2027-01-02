-- Keep previous single-address questionnaires readable. The public projection
-- already replaces the whole targets object with empty strings.
create function private.expert_targets(config jsonb) returns table(network text, identifier text)
language sql immutable set search_path = '' as $$
	select key, value from jsonb_each_text(config->'targets')
	where key in ('github','x','email') and value<>''
	union
	select p->>'network',p->>'identifier' from jsonb_array_elements(config->'targets'->'people') p
$$;

create function private.invited_expert(config jsonb, person jsonb) returns boolean
language sql stable set search_path = '' as $$
	select exists(select from private.expert_targets(config) t
		where t.identifier<>'' and t.identifier=case when t.network='site' then private.my_page()::text else person->>t.network end)
$$;
revoke all on function private.expert_targets(jsonb),private.invited_expert(jsonb,jsonb) from public,anon,authenticated;

create or replace function private.can_answer(config jsonb, person jsonb) returns boolean
language sql stable set search_path = '' as $$
	select config->'open'='true' or private.invited_expert(config,person)
$$;

-- Only verified recipients can collect invitations. Do not expose which
-- addresses have an account to the editor or deliver twice through two identities.
create table private.expert_invitations (
	build_id uuid references public.items on delete cascade,
	network text not null, identifier text not null,
	sender uuid not null references public.profiles on delete cascade,
	lang public.writing_lang not null,
	body text not null check(char_length(body) between 1 and 2000),
	primary key(build_id,network,identifier)
);
create index expert_recipient on private.expert_invitations(network,identifier);
create table private.expert_deliveries (
	build_id uuid references public.items on delete cascade,
	recipient uuid references public.profiles on delete cascade,
	primary key(build_id,recipient)
);
alter table private.expert_invitations enable row level security;
alter table private.expert_deliveries enable row level security;
revoke all on private.expert_invitations,private.expert_deliveries from public,anon,authenticated;

-- Deliver to existing accounts now. Later sign-ins use the same receipt.
-- Respect the existing direct-message limit for the sender.
create function private.deliver_expert_invitations(work uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
	with targets as materialized (
		select * from private.expert_invitations where build_id=work and sender=auth.uid()
	), matches as (
		select t.*,u.id as recipient from targets t join auth.users u on lower(u.email)=t.identifier
		where t.network='email' and u.email_confirmed_at is not null
		union all
		select t.*,p.id from targets t join public.profiles p on p.item_id::text=t.identifier where t.network='site'
		union all
		select t.*,a.user_id from targets t join auth.identities a
			on t.network=case a.provider when 'twitter' then 'x' else a.provider end
			and t.identifier=lower(coalesce(a.identity_data->>'user_name',a.identity_data->>'preferred_username',a.identity_data->>'screen_name'))
		where t.network in ('github','x')
	), recipients as materialized (
		select distinct on (m.recipient) m.* from matches m join auth.users u on u.id=m.recipient
		join public.profiles p on p.id=u.id join public.items i on i.id=p.item_id
		where m.recipient<>m.sender and i.status='published' and u.deleted_at is null
			and (u.banned_until is null or u.banned_until<=now())
			and not exists(select from private.expert_deliveries d where d.build_id=work and d.recipient=m.recipient)
		order by m.recipient,m.network
		limit greatest(0,10-(select count(*) from public.direct_messages where sender=auth.uid() and created_at>now()-interval '1 minute'))
	), sent as (
		insert into private.expert_deliveries(build_id,recipient)
		select work,r.recipient from recipients r on conflict do nothing returning recipient
	)
	insert into public.direct_messages(sender,recipient,lang,body)
	select r.sender,r.recipient,r.lang,r.body from recipients r join sent using(recipient);
end
$$;
revoke all on function private.deliver_expert_invitations(uuid) from public,anon,authenticated;

create or replace function private.save_expert_settings(build uuid, config jsonb) returns void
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
		and coalesce(jsonb_typeof(config->'targets'->'people'),'array')='array'
		and coalesce(jsonb_array_length(config->'targets'->'people'),0)<=50
		and (config->'open'='true' or exists(select from private.expert_targets(config))),false)
		then perform private.refuse('expert.question_error'); end if;
	if exists (select from private.expert_targets(config) t where not coalesce(case t.network
		when 'email' then char_length(t.identifier)<=254 and t.identifier ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
		when 'github' then t.identifier ~ '^[a-z0-9-]{1,39}$'
		when 'x' then t.identifier ~ '^[a-z0-9_]{1,15}$'
		when 'site' then exists(select from public.profiles p join public.items i on i.id=p.item_id
			where i.id::text=t.identifier and i.status='published')
		end,false)) then perform private.refuse('expert.invite_error'); end if;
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
	delete from private.expert_invitations e where e.build_id=build and not exists (
		select from private.expert_targets(config) t where t.network=e.network and t.identifier=e.identifier
	);
	if config->'targets'->>'message' <> '' then
		insert into private.expert_invitations(build_id,network,identifier,sender,lang,body)
		select build,network,identifier,auth.uid(),(config->'targets'->>'language')::public.writing_lang,config->'targets'->>'message'
		from private.expert_targets(config) on conflict do nothing;
		perform private.deliver_expert_invitations(build);
	end if;
	insert into private.expert_settings values (build,jsonb_set(config #- '{targets,message}' #- '{targets,language}','{version}',to_jsonb(gen_random_uuid())))
		on conflict (build_id) do update set config=excluded.config;
end
$$;

create or replace function private.submit_opinion(build uuid, entry jsonb, picture text) returns text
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
	result := case when org<>'' or not private.invited_expert(cfg,person) then 'pending' else 'published' end;
	insert into private.opinions(build_id,author,name,organization,confirmed_email,proof,verified,questions,answers,picture,state)
	values (build,me,btrim(entry->>'name'),org,mail,proof,verified,cfg->'questions',entry->'answers',picture,result);
	return result;
end
$$;


create function private.receive_expert_invitations() returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.active_profile();
	identity jsonb := private.expert_identity() || jsonb_build_object('site',private.my_page());
begin
	if me is null then return; end if;
	with matches as materialized (
		select distinct on (e.build_id) e.* from jsonb_each_text(identity) a
		join private.expert_invitations e on e.network=a.key and e.identifier=a.value
		join public.items i on i.id=e.build_id
		where e.sender<>me and i.status='published' and i.outcome is null
			and not exists(select from private.expert_deliveries d where d.build_id=e.build_id and d.recipient=me)
		order by e.build_id,e.network
	), sent as (
		insert into private.expert_deliveries(build_id,recipient)
		select m.build_id,me from matches m on conflict do nothing returning build_id
	)
	insert into public.direct_messages(sender,recipient,lang,body)
	select m.sender,me,m.lang,m.body from matches m join sent using(build_id);
end
$$;
create function public.receive_expert_invitations() returns void language sql security invoker set search_path = '' as $$
	select private.receive_expert_invitations()
$$;

-- Opinion names and review links belong in private News, never in public history.
create function private.expert_news() returns table(build uuid, entry uuid, author_name text, stamp timestamptz, pending boolean)
language sql stable security definer set search_path = '' as $$
	select o.build_id,o.id,o.name,o.created_at,o.state='pending'
	from private.opinions o join public.items i on i.id=o.build_id
	where private.active_profile() is not null and private.may_manage(o.build_id) and i.status='published'
		and o.author<>auth.uid() and o.state<>'rejected'
	order by o.created_at desc limit 50
$$;
create function public.expert_news() returns setof jsonb language sql stable security invoker set search_path = '' as $$
	select to_jsonb(n) from private.expert_news() n
$$;
revoke all on function private.receive_expert_invitations(), public.receive_expert_invitations(),
	private.expert_news(), public.expert_news() from public,anon,authenticated;
grant execute on function private.receive_expert_invitations(), public.receive_expert_invitations(),
	private.expert_news(), public.expert_news() to authenticated;
create or replace function public.unread_news() returns integer
language sql stable security invoker set search_path = '' as $$
	select (select count(*) from private.team_invitations())::integer +
		(select count(*) from private.expert_news() n where n.stamp > private.news_seen_at())::integer +
		count(*)::integer from private.feed_entries(100) entry where entry.stamp > private.news_seen_at()
$$;
