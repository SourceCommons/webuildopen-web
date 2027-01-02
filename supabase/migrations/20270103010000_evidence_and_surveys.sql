-- A name attested by LinkedIn is private review evidence, never an organisation check.
alter table private.opinions add column linkedin_name text;

create function private.linkedin_name(person uuid) returns text
language sql stable security definer set search_path = '' as $$
	select nullif(left(btrim(coalesce(identity_data->>'name',identity_data->>'full_name',
		concat_ws(' ',identity_data->>'given_name',identity_data->>'family_name'))),160),'')
	from auth.identities where user_id=person and provider='linkedin_oidc' limit 1
$$;

-- Secondary addresses never change the login, profile, or recipients of invitations.
create table private.work_challenges (
	person uuid primary key references public.profiles on delete cascade,
	address text not null, digest bytea, sent timestamptz not null default now(),
	attempts integer not null default 0, confirmed_until timestamptz
);
alter table private.work_challenges enable row level security;
revoke all on private.work_challenges from public, anon, authenticated;

create function private.professional_address(mail text) returns boolean
language sql immutable set search_path = '' as $$
	select coalesce(length(mail)<=254 and mail ~ '^[^@[:space:]]+@[a-z0-9][a-z0-9.-]*[.][a-z]{2,63}$'
		and mail not like '%..%' and not private.is_shared_mailbox(split_part(mail,'@',2)),false)
$$;

create function private.work_emails(person_id uuid) returns text[]
language sql stable security definer set search_path = '' as $$
	select array(select distinct mail from (
		select lower(email) mail from auth.users where id=person_id and email_confirmed_at is not null and deleted_at is null
		union all select lower(identity_data->>'email') from auth.identities where user_id=person_id
			and provider in ('google','github','linkedin_oidc') and identity_data->>'email_verified'='true'
		union all select address from private.work_challenges where person=person_id and confirmed_until>now()
	) known where private.professional_address(mail) order by mail)
$$;

create function private.work_sender() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
	if to_regclass('vault.secrets') is null or to_regnamespace('net') is null then return false; end if;
	return (select count(*)=2 from vault.secrets where name in ('brevo_api_key','brevo_from'));
end
$$;

create function private.work_email_code(address_input text, code_input text, locale text) returns text
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.active_profile();
	mail text := lower(btrim(address_input));
	token text;
	sender text;
	api_key text;
begin
	if me is null or not private.professional_address(mail) then perform private.refuse('expert.verify_error'); end if;
	perform 1 from public.profiles where id=me for update;
	if mail=any(private.work_emails(me)) then return 'verified'; end if;
	if code_input is not null then
		-- A failed attempt must commit, so return a result instead of raising.
		update private.work_challenges set attempts=attempts+1
			where person=me and address=mail and attempts<5 and sent>now()-interval '10 minutes' and digest is not null;
		if not found then return 'invalid'; end if;
		update private.work_challenges set digest=null,confirmed_until=now()+interval '30 days'
			where person=me and address=mail and digest=sha256(convert_to(upper(btrim(code_input)),'UTF8'));
		if found then return 'verified'; end if;
		return 'invalid';
	end if;
	if not private.work_sender() then perform private.refuse('expert.sender_off'); end if;
	if exists(select from private.work_challenges where (person=me or address=mail) and sent>now()-interval '2 minutes')
		then perform private.refuse('error.too_fast'); end if;
	token := upper(left(gen_random_uuid()::text,8));
	select decrypted_secret into api_key from vault.decrypted_secrets where name='brevo_api_key';
	select decrypted_secret into sender from vault.decrypted_secrets where name='brevo_from';
	insert into private.work_challenges(person,address,digest) values(me,mail,sha256(convert_to(token,'UTF8')))
		on conflict(person) do update set address=mail,digest=excluded.digest,sent=now(),attempts=0,confirmed_until=null;
	perform net.http_post(url:='https://api.brevo.com/v3/smtp/email',
		headers:=jsonb_build_object('api-key',api_key,'Content-Type','application/json'),
		body:=jsonb_build_object('sender',jsonb_build_object('email',sender,'name','We Build Open'),
			'to',jsonb_build_array(jsonb_build_object('email',mail)),
			'subject',case when locale='fr' then 'Vérifiez votre adresse professionnelle' else 'Verify your work email' end,
			'textContent',case when locale='fr' then 'Votre code We Build Open est '||token||'. Il est valable 10 minutes. Ne le partagez pas.'
				else 'Your We Build Open code is '||token||'. It expires in 10 minutes. Do not share it.' end));
	return 'sent';
end
$$;
create function public.work_email_code(address_input text, code_input text, locale text) returns text
language sql security invoker set search_path = '' as $$ select private.work_email_code(address_input,code_input,locale) $$;
revoke all on function private.linkedin_name(uuid),private.professional_address(text),private.work_emails(uuid),private.work_sender(),
	private.work_email_code(text,text,text),public.work_email_code(text,text,text) from public,anon,authenticated;
grant execute on function private.work_email_code(text,text,text),public.work_email_code(text,text,text) to authenticated;

create function private.check_form(config jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
	q jsonb;
	n int;
	r int;
begin
	if not coalesce(octet_length(config::text)<=256000 and jsonb_typeof(config->'questions')='array'
		and jsonb_array_length(config->'questions') between 1 and 24
		and (select count(distinct x->>'id') from jsonb_array_elements(config->'questions') x)=jsonb_array_length(config->'questions')
		and (not (config ? 'language') or config->>'language' in ('fr','en')),false)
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
				else q->>'type' in ('single','multiple','rank') and r=0 and (n>=2 or (n=1 and q->'other'='true')) end,false)
			then perform private.refuse('expert.question_error'); end if;
	end loop;
	if not private.valid_expert_rules(config->'questions') then perform private.refuse('expert.rule_error'); end if;
end
$$;
revoke all on function private.check_form(jsonb) from public,anon,authenticated;

create or replace function private.save_expert_settings(build uuid, config jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
	p jsonb;
begin
	perform 1 from public.items where id=build and type='build' and status='published' for update;
	if not found or private.active_profile() is null or not private.may_manage(build) then
		perform private.refuse('error.edit.not_yours');
	end if;
	if config->>'version' is distinct from private.expert_config(build)->>'version' then perform private.refuse('expert.changed'); end if;
	if not coalesce(octet_length(config::text)<=256000
		and (not (config ? 'language') or config->>'language' in ('en','fr'))
		and (not (config ? 'translatedCriteria') or (config->'translatedCriteria'->>'to' in ('fr','en')
			and jsonb_typeof(config->'translatedCriteria'->'text')='string')) and jsonb_typeof(config->'questions')='array'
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
	perform private.check_form(config);
	if coalesce(config->>'checks','any') not in ('any','work','linkedin','either')
		or (config ? 'proofs' and (jsonb_typeof(config->'proofs')<>'array' or jsonb_array_length(config->'proofs')>16))
		then perform private.refuse('expert.proof_error'); end if;
	for p in select value from jsonb_array_elements(config->'proofs') loop
		if not coalesce(p->>'kind' in ('email','github','x') or (p->>'kind'='custom'
			and jsonb_typeof(p->'text')='string' and char_length(btrim(p->>'text')) between 1 and 300
			and p->>'icon' in ('hat','at','certificate','shield','badge','check','email','github','x','linkedin','building','book','link','globe','briefcase')
			and (not (p ? 'translated') or (p->'translated'->>'to' in ('fr','en') and jsonb_typeof(p->'translated'->'text')='string'))),false)
			then perform private.refuse('expert.proof_error'); end if;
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
	linkedin text;
	policy text;
	verified boolean;
	result text;
	snapshot jsonb;
	q jsonb;
	reply jsonb;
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
	policy := coalesce(cfg->>'checks','any');
	if entry->>'via'='linkedin' then
		if policy not in ('linkedin','either') then perform private.refuse('expert.verify_error'); end if;
		linkedin := private.linkedin_name(me);
		if linkedin is null then perform private.refuse('expert.linkedin_error'); end if;
		org := '';
		proof := '';
		verified := true;
	elsif org<>'' then
		mail := lower(btrim(entry->>'email'));
		if policy='linkedin' or mail is null or not (mail=any(private.work_emails(me)))
			then perform private.refuse('expert.verify_error'); end if;
		proof := '';
		verified := true;
	else
		if policy<>'any' then perform private.refuse('expert.verify_error'); end if;
		if proof !~ '^https://[^/[:space:]@]+[.][^/[:space:]@]+(/[^[:space:]]*)?$' or length(proof)>300
			then perform private.refuse('expert.identity_error'); end if;
		verified := ((person->>'github')<>'' and proof='https://github.com/'||(person->>'github'))
			or ((person->>'x')<>'' and proof='https://x.com/'||(person->>'x'));
	end if;
	result := case when org<>'' or linkedin is not null or not private.invited_expert(cfg,person) then 'pending' else 'published' end;
	-- Keep translated answers with their own question so the existing visibility filter
	-- drops both together, including when a manager later restricts the question.
	if octet_length((entry->'replies')::text)>256000 then perform private.refuse('expert.answer_error'); end if;
	snapshot := '[]';
	for q in select value from jsonb_array_elements(cfg->'questions') loop
		reply := entry->'replies'->(q->>'id');
		q := q - 'rules' - 'any' - 'reply';
		if reply is not null then
			if not coalesce(reply->>'to' in ('fr','en') and (q->>'type'='text' or q->'other'='true')
				and jsonb_array_length(reply->'values')=jsonb_array_length(entry->'answers'->(q->>'id'))
				and not exists(select from jsonb_array_elements(reply->'values') v where jsonb_typeof(v)<>'string'),false)
				then perform private.refuse('expert.answer_error'); end if;
			q := q || jsonb_build_object('reply',reply);
		end if;
		snapshot := snapshot || jsonb_build_array(q);
	end loop;
	insert into private.opinions(build_id,author,name,organization,confirmed_email,proof,verified,questions,answers,picture,state,linkedin_name)
	values (build,me,btrim(entry->>'name'),org,mail,proof,verified,snapshot,entry->'answers',picture,result,linkedin);
	return result;
end
$$;

create or replace function private.review_opinion(build uuid, entry uuid, decision text, affiliation boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
	o private.opinions;
begin
	if private.active_profile() is null or not private.may_manage(build) or decision not in ('published','rejected')
		then perform private.refuse('error.edit.not_yours'); end if;
	select * into o from private.opinions where id=entry and build_id=build for update;
	if not found or o.state='rejected' or o.state=decision then perform private.refuse('expert.changed'); end if;
	if decision='published' and o.organization<>'' and (affiliation is not true or o.confirmed_email is null
		or not (o.confirmed_email=any(private.work_emails(o.author))))
		then perform private.refuse('expert.affiliation_error'); end if;
	if decision='published' and o.linkedin_name is not null and o.linkedin_name is distinct from private.linkedin_name(o.author)
		then perform private.refuse('expert.linkedin_error'); end if;
	update private.opinions set state=decision,reviewer=auth.uid(),reviewed_at=now() where id=entry;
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
		) || case when manage then jsonb_build_object('email',coalesce(o.confirmed_email,''),'linkedin',o.linkedin_name) else '{}' end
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
	return jsonb_build_object('settings',cfg,'allowed',allowed,'identity',case when mode='write' and private.active_profile() is not null then person || jsonb_build_object(
			'work',private.work_emails(auth.uid()),'sender',private.work_sender(),'linkedin',private.linkedin_name(auth.uid())) else blank end,
		'opinions',entries,'totals',totals);
end
$$;

-- Surveys are scoped to a request. Responses never create expert credentials.
create table private.surveys (
	request uuid primary key references public.items on delete cascade,
	config jsonb not null
);
create table private.survey_responses (
	request uuid references private.surveys on delete cascade,
	respondent uuid references public.profiles on delete cascade,
	snapshot jsonb not null,
	answers jsonb not null,
	submitted timestamptz not null default now(),
	primary key(request,respondent)
);
alter table private.surveys enable row level security;
alter table private.survey_responses enable row level security;
revoke all on private.surveys,private.survey_responses from public,anon,authenticated;

create function private.survey_manager(work uuid) returns boolean
language sql stable security definer set search_path='' as $$
	select private.active_profile() is not null and coalesce(private.is_superadmin()
		or private.leads(work) or private.is_maintainer(private.build_of(work)),false)
$$;

create function private.survey_read(work uuid, mode text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
	manager boolean := private.survey_manager(work);
	cfg jsonb;
	active boolean;
	published boolean;
	result jsonb;
	rows_json jsonb;
begin
	select s.config, i.outcome is null and coalesce(s.config->'open'='true',false)
		into cfg,active from public.items i left join private.surveys s on s.request=i.id
		where i.id=work and i.is_missing and i.type<>'build' and i.status='published';
	if not found then perform private.refuse('error.choice'); end if;
	published := coalesce(cfg->'publish'='true',false);
	result := jsonb_build_object('manager',manager,'open',active,'publish',published,'exists',cfg is not null,
		'answered',exists(select from private.survey_responses where request=work and respondent=auth.uid()));
	if mode='status' then return result; end if;
	if mode in ('edit','full') and manager is not true then perform private.refuse('error.edit.not_yours'); end if;
	if mode='edit' or (mode='answer' and active) then return result || jsonb_build_object('config',cfg); end if;
	if mode='full' or (mode='public' and published) then
		-- Require visibility both when the participant replied and today. Remove branching rules.
		select coalesce(jsonb_agg(jsonb_build_object('questions',v.questions,'answers',v.answers) order by r.submitted),'[]')
		into rows_json from private.survey_responses r cross join lateral (
			select jsonb_agg(q-'rules'-'any'-'reply' order by pos) questions,
				jsonb_object_agg(q->>'id',r.answers->(q->>'id')) answers
			from jsonb_array_elements(r.snapshot) with ordinality a(q,pos)
			left join jsonb_array_elements(cfg->'questions') c on c->>'id'=q->>'id'
			where r.answers ? (q->>'id') and (mode='full' or (q->'show'='true' and c->'show'='true'
				and q->'team'='false' and c->'team'='false'))
		) v where r.request=work and v.answers is not null;
		return result || jsonb_build_object('rows',rows_json);
	end if;
	perform private.refuse('expert.restricted');
end
$$;

create function private.survey_write(work uuid, command text, payload jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
	cfg jsonb;
	me uuid := private.active_profile();
begin
	perform 1 from public.items where id=work and is_missing and type<>'build' and outcome is null and status='published' for update;
	if not found or me is null then perform private.refuse('expert.restricted'); end if;
	select config into cfg from private.surveys where request=work;
	if command='save' and not private.survey_manager(work) then perform private.refuse('error.edit.not_yours'); end if;
	if payload->>'version' is distinct from coalesce(cfg->>'version','00000000-0000-4000-8000-000000000001')
		then perform private.refuse('expert.changed'); end if;
	if command='save' then
		perform private.check_form(payload);
		if jsonb_typeof(payload->'open') is distinct from 'boolean' or jsonb_typeof(payload->'publish') is distinct from 'boolean'
			or exists(select from jsonb_array_elements(payload->'questions') q where btrim(q->>'label')='')
			then perform private.refuse('expert.question_error'); end if;
		insert into private.surveys(request,config) values(work,
			(payload-'targets'-'criteria'-'proofs'-'checks') || jsonb_build_object('version',gen_random_uuid(),'criteria','',
			'targets',jsonb_build_object('github','','email','','x','')))
			on conflict(request) do update set config=excluded.config;
	elsif command='answer' and cfg->'open'='true' then
		if private.valid_answers(cfg->'questions',payload->'answers') is not true then perform private.refuse('expert.answer_error'); end if;
		insert into private.survey_responses(request,respondent,snapshot,answers)
			values(work,me,cfg->'questions',payload->'answers') on conflict do nothing;
		if not found then perform private.refuse('expert.answered'); end if;
	else perform private.refuse('expert.restricted');
	end if;
end
$$;

create function public.survey_read(work uuid,mode text) returns jsonb
language sql stable security invoker set search_path='' as $$ select private.survey_read(work,mode) $$;
create function public.survey_write(work uuid,command text,payload jsonb) returns void
language sql security invoker set search_path='' as $$ select private.survey_write(work,command,payload) $$;
revoke all on function private.survey_manager(uuid),private.survey_read(uuid,text),public.survey_read(uuid,text),
	private.survey_write(uuid,text,jsonb),public.survey_write(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.survey_read(uuid,text),public.survey_read(uuid,text) to anon,authenticated;
grant execute on function private.survey_write(uuid,text,jsonb),public.survey_write(uuid,text,jsonb) to authenticated;
