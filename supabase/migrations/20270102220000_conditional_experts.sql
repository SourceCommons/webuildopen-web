-- Keep original answers as the only inputs to conditions and counts.
-- An opinion keeps the bilingual question as it was when submitted.
create function private.valid_expert_rules(questions jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
	earlier jsonb := '{}';
	q jsonb;
	r jsonb;
	parent jsonb;
	kind text;
	v text;
	cap integer;
	guarded text[];
begin
	for q in select value from jsonb_array_elements(questions) loop
		cap := jsonb_array_length(q->'options') + case when q->'other'='true' then 5 else 0 end;
		if q ? 'reply' or not coalesce(
			(not (q ? 'other') or (q->>'type' in ('single','multiple') and jsonb_typeof(q->'other')='boolean'
				and not exists (select from jsonb_array_elements_text(q->'options') opt where opt like '~other:%')))
			and (not (q ? 'hint') or (jsonb_typeof(q->'hint')='string' and length(q->>'hint')<=500))
			and (not (q ? 'format') or (q->>'type'='text' and q->>'format' in ('long','short','number','date')))
			and (not (q ? 'any') or jsonb_typeof(q->'any')='boolean')
			and (not (q ?| array['min','max']) or (q->>'type'='multiple'
				and (not (q ? 'min') or jsonb_typeof(q->'min')='number')
				and (not (q ? 'max') or jsonb_typeof(q->'max')='number')
				and coalesce((q->>'min')::int,1) between 1 and coalesce((q->>'max')::int,cap)
				and coalesce((q->>'max')::int,cap)<=cap))
			and (not (q ? 'rules') or (jsonb_typeof(q->'rules')='array' and jsonb_array_length(q->'rules')<=26))
			and (not (q ? 'translated') or (q->'translated'->>'to' in ('en','fr')
				and jsonb_typeof(q->'translated'->'label')='string' and jsonb_typeof(q->'translated'->'hint')='string'
				and jsonb_array_length(q->'translated'->'rows')=jsonb_array_length(q->'rows')
				and jsonb_array_length(q->'translated'->'options')=jsonb_array_length(q->'options')
				and not exists(select from jsonb_array_elements((q->'translated'->'rows')||(q->'translated'->'options')) a
					where jsonb_typeof(a)<>'string'))),false) then return false; end if;
		guarded := '{}';
		for r in select value from jsonb_array_elements(q->'rules') loop
			if r ? 'choice' then
				if not coalesce(q->>'type' in ('single','multiple') and jsonb_typeof(r->'choice')='string'
					and q->'options' ? (r->>'choice') and (r->>'choice')<>all(guarded),false) then return false; end if;
				guarded := array_append(guarded,r->>'choice');
			end if;
			parent := earlier->(r->>'source');
			kind := parent->>'type';
			v := r->>'value';
			if parent is null or not coalesce(jsonb_typeof(r->'value')='string' and length(v)<=160 and
				case when r->>'op' in ('empty','answered') then true
				when r->>'op'='other' then parent->'other'='true'
				when r->>'op'='contains' then kind='text' and coalesce(parent->>'format','long') in ('short','long') and btrim(v)<>''
				when r->>'op' in ('is','not','above','below') then
					case when kind='stars' then v ~ '^[1-5]$'
						when kind='scale' then v ~ '^([0-9]|10)$'
						when parent->>'format'='number' then v ~ '^-?[0-9]{1,15}([.][0-9]{1,10})?$'
						else kind in ('single','multiple','matrix') and r->>'op' in ('is','not') and parent->'options' ? v end
				else false end,false) then return false; end if;
		end loop;
		if jsonb_array_length(q->'rules')-cardinality(guarded)>6 or
			(cardinality(guarded)>0 and cap-cardinality(guarded)<coalesce((q->>'min')::int,1)) then return false; end if;
		earlier := earlier || jsonb_build_object(q->>'id',q);
	end loop;
	return true;
end
$$;

create function private.expert_visible(q jsonb, seen jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
	r jsonb;
	a jsonb;
	matches boolean;
	any_rule boolean := coalesce(q->'any'='true',false);
begin
	if not exists(select from jsonb_array_elements(q->'rules') x where not (x ? 'choice')) then return true; end if;
	for r in select value from jsonb_array_elements(q->'rules') loop
		if r ? 'choice' then continue; end if;
		a := seen->(r->>'source');
		matches := a is not null and case r->>'op'
			when 'answered' then a<>'[]'
			when 'empty' then a='[]'
			when 'is' then a ? (r->>'value')
			when 'not' then a<>'[]' and not (a ? (r->>'value'))
			when 'other' then exists(select from jsonb_array_elements_text(a) v where v like '~other:%')
			when 'contains' then exists(select from jsonb_array_elements_text(a) v where strpos(lower(v),lower(r->>'value'))>0)
			when 'above' then exists(select from jsonb_array_elements_text(a) v where v::numeric>(r->>'value')::numeric)
			when 'below' then exists(select from jsonb_array_elements_text(a) v where v::numeric<(r->>'value')::numeric)
			else false end;
		if matches=any_rule then return any_rule; end if;
	end loop;
	return not any_rule;
end
$$;
revoke all on function private.valid_expert_rules(jsonb),private.expert_visible(jsonb,jsonb) from public,anon,authenticated;

create or replace function private.valid_answers(questions jsonb, answers jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
	q jsonb;
	a jsonb;
	n int;
	kind text;
	seen jsonb := '{}';
begin
	if jsonb_typeof(answers) is distinct from 'object' or answers='{}' or octet_length(answers::text)>64000 then return false; end if;
	for q in select value from jsonb_array_elements(questions) loop
		if not private.expert_visible(q,seen) then continue; end if;
		a := answers->(q->>'id');
		if exists(select from jsonb_array_elements(q->'rules') r where r ? 'choice' and a ? (r->>'choice')
			and not private.expert_visible(jsonb_build_object('rules',jsonb_build_array(r - 'choice')),seen)) then return false; end if;
		seen := seen || jsonb_build_object(q->>'id',coalesce(a,'[]'::jsonb));
		if a is null and q->'required'='false' then continue; end if;
		if jsonb_typeof(a) is distinct from 'array' then return false; end if;
		kind := q->>'type';
		n := jsonb_array_length(a);
		if n not between coalesce((q->>'min')::int,1) and coalesce((q->>'max')::int,25)
			or n <> (case when kind in ('stars','matrix') then greatest(1,jsonb_array_length(q->'rows'))
			when kind='rank' then jsonb_array_length(q->'options') when kind='multiple' then n else 1 end)
			or (kind in ('rank','multiple') and n<>(select count(distinct v) from jsonb_array_elements(a) v))
			or exists (select from jsonb_array_elements(a) v where jsonb_typeof(v)<>'string')
			or exists (select from jsonb_array_elements_text(a) v where not case kind
				when 'text' then case coalesce(q->>'format','long')
					when 'short' then length(btrim(v)) between 1 and 240
					when 'number' then v ~ '^-?[0-9]{1,15}([.][0-9]{1,10})?$'
					when 'date' then v ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and to_char(v::date,'YYYY-MM-DD')=v
					else length(btrim(v)) between 1 and 4000 end
				when 'stars' then v ~ '^[1-5]$'
				when 'scale' then v ~ '^([0-9]|10)$'
				when 'rank' then v in (select generate_series(1,n)::text)
				else (q->'options') ? v or (coalesce(q->'other'='true',false) and v like '~other:%'
					and length(btrim(substr(v,8))) between 1 and 160 and v !~ '[\r\n]'
					and not exists(select from jsonb_array_elements_text(q->'options') opt where lower(opt)=lower(btrim(substr(v,8))))) end)
			or (q->'other'='true' and exists (select from jsonb_array_elements_text(a) v where v like '~other:%'
				having count(*)>5 or count(*)<>count(distinct lower(btrim(substr(v,8)))))) then return false;
		end if;
		answers := answers - (q->>'id');
	end loop;
	return answers='{}';
exception when invalid_datetime_format or datetime_field_overflow then return false;
end
$$;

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
	insert into private.opinions(build_id,author,name,organization,confirmed_email,proof,verified,questions,answers,picture,state)
	values (build,me,btrim(entry->>'name'),org,mail,proof,verified,snapshot,entry->'answers',picture,result);
	return result;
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
