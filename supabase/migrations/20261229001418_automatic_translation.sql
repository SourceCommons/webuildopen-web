-- We Build Open: automatic translations, written on behalf of the author.
-- The site asks for one text to translate, translates it, then hands it back.
-- No secret key is needed: a person can only bring the translations of what they
-- wrote or look after, and a translation reviewed by someone is never replaced.

-- Which version of the original the machine translated: the date of that version.
-- Different from the date of the original today: translate again.
alter table public.item_texts add column translated_at timestamptz;

-- What was asked for, to stay within the free daily share of the translation service.
create table private.translation_runs (
	id bigint generated always as identity primary key,
	profile_id uuid references public.profiles (id) on delete set null,
	target uuid not null,
	lang public.site_lang not null,
	-- Version of the original, and what was kept for it. The history only shows what
	-- people wrote, so this is where to look when a translation seems odd.
	source_at timestamptz not null,
	characters integer not null,
	result jsonb,
	created_at timestamptz not null default now(),
	done_at timestamptz
);
create index translation_runs_by_target on private.translation_runs (target, lang, created_at);
create index translation_runs_by_day on private.translation_runs (created_at);
create index translation_runs_by_profile on private.translation_runs (profile_id);
alter table private.translation_runs enable row level security;
revoke all on private.translation_runs from public, anon, authenticated;

-- Texts of the visitor that wait for a translation, most recent first.
create function private.waiting_translations(me uuid)
returns table (kind text, target uuid, lang text, source_lang text, source_at timestamptz, fields jsonb)
language sql stable security definer set search_path = '' as $$
	select 'item', i.id, t.lang::text, o.lang::text, o.updated_at, jsonb_build_object(
		'title', o.title, 'summary', o.summary, 'body', o.body, 'already', o.already, 'todo', o.todo
	)
	from public.items i
	join public.item_texts o on o.item_id = i.id and o.provenance = 'original' and o.title <> ''
	join public.item_texts t on t.item_id = i.id and t.lang in ('fr', 'en') and t.lang <> o.lang
	where i.status = 'published'
		and (i.created_by = me or exists (
			select 1 from public.item_maintainers m where m.item_id = i.id and m.profile_id = me
		))
		and (t.provenance = 'pending' or (t.provenance = 'automatic' and t.translated_at is distinct from o.updated_at))
	union all
	select 'message', m.id, site.lang, o.lang::text, m.created_at, jsonb_build_object('text', o.body)
	from public.messages m
	join public.message_texts o on o.message_id = m.id and o.provenance = 'original'
	cross join unnest(array['fr', 'en']) as site (lang)
	where m.author = me and m.status = 'published' and site.lang <> o.lang
		and not exists (select 1 from public.message_texts x where x.message_id = m.id and x.lang = site.lang)
	order by 5 desc
$$;

-- Hands over one text to translate, or nothing. A text is given to one request
-- at a time, a few times a day at most, and within the limits of the day.
create function private.claim_translation() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
	-- Characters per day, for everyone and for one person. A call counts for 300
	-- more, the length of its instructions.
	everyone constant integer := 250000;
	each_person constant integer := 60000;
	me uuid := auth.uid();
	today timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
	spent bigint;
	spent_by_me bigint;
	job record;
begin
	if me is null then
		return null;
	end if;
	perform pg_advisory_xact_lock(hashtextextended('translation', 0));
	select coalesce(sum(r.characters), 0), coalesce(sum(r.characters) filter (where r.profile_id = me), 0)
	into spent, spent_by_me from private.translation_runs r where r.created_at >= today;
	if spent >= everyone or spent_by_me >= each_person then
		return null;
	end if;
	select w.* into job from private.waiting_translations(me) w
	where not exists (
		select 1 from private.translation_runs r
		where r.target = w.target and r.lang = w.lang and r.done_at is null
			and r.created_at > now() - interval '2 minutes'
	) and (
		-- A text that always fails must not use up the share of the others.
		select count(*) < 12 and count(*) filter (where r.created_at > now() - interval '1 day') < 4
		from private.translation_runs r
		where r.target = w.target and r.lang = w.lang and r.source_at = w.source_at
	)
	order by w.source_at desc limit 1;
	if job.target is null then
		return null;
	end if;
	insert into private.translation_runs (profile_id, target, lang, source_at, characters)
	values (me, job.target, job.lang, job.source_at, 300 + (
		select sum(char_length(value)) from jsonb_each_text(job.fields)
	));
	return to_jsonb(job);
end
$$;

-- Keeps a translation, unless the original changed or someone wrote a better one
-- in the meantime.
create function private.save_translation(
	kind text, target uuid, lang text, source_at timestamptz, fields jsonb
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
	run bigint;
begin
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
	if kind = 'item' then
		update public.item_texts t set
			title = fields ->> 'title', summary = fields ->> 'summary', body = fields ->> 'body',
			already = fields ->> 'already', todo = fields ->> 'todo',
			provenance = 'automatic', translated_at = save_translation.source_at
		-- Asked again here: someone may be saving their own version right now.
		where t.item_id = save_translation.target and t.lang = save_translation.lang
			and t.provenance in ('pending', 'automatic');
		if not found then
			return false;
		end if;
	else
		insert into public.message_texts (message_id, lang, provenance, body)
		values (save_translation.target, save_translation.lang, 'automatic', fields ->> 'text')
		on conflict do nothing;
	end if;
	update private.translation_runs set done_at = clock_timestamp(), result = fields where id = run;
	return true;
end
$$;

-- The two triggers below only learn to recognise the machine: it is the only one
-- that writes translated_at, a column nobody else may send.

create or replace function private.prepare_text() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	name text := new.title;
	by_machine boolean := tg_op = 'UPDATE' and new.translated_at is distinct from old.translated_at;
begin
	if tg_op = 'UPDATE' then
		if new.item_id <> old.item_id or new.lang <> old.lang then
			perform private.refuse('error.item.unknown');
		end if;
		if auth.uid() is not null and not by_machine then
			new.provenance := case when old.provenance = 'original' then 'original' else 'reviewed' end;
		end if;
		new.slug := old.slug;
	end if;
	if not by_machine then
		new.updated_by := coalesce(auth.uid(), new.updated_by);
	end if;
	new.updated_at := now();
	if new.lang not in ('fr', 'en') then
		new.slug := null;
		return new;
	end if;
	if new.provenance = 'pending' then
		select t.title into name from public.item_texts t
		where t.item_id = new.item_id and t.provenance = 'original';
	end if;
	if tg_op = 'INSERT' or new.title <> old.title then
		new.slug := private.free_slug(new.lang, name, new.item_id);
	end if;
	return new;
end
$$;

create or replace function private.record_text() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	old_fields jsonb;
	new_fields jsonb := jsonb_build_object(
		'title', new.title, 'summary', new.summary, 'body', new.body, 'already', new.already, 'todo', new.todo
	);
begin
	if tg_op = 'INSERT' then
		-- Both languages of the site need an address, even before a translation.
		if new.provenance = 'original' then
			insert into public.item_texts (item_id, lang, provenance, updated_by)
			select new.item_id, site.lang, 'pending', new.updated_by
			from unnest(array['fr', 'en']) as site (lang) where site.lang <> new.lang
			on conflict do nothing;
		end if;
		return null;
	end if;

	old_fields := jsonb_build_object(
		'title', old.title, 'summary', old.summary, 'body', old.body, 'already', old.already, 'todo', old.todo
	);
	if new.slug is distinct from old.slug then
		delete from public.slug_redirects where lang = new.lang and slug = new.slug;
		insert into public.slug_redirects (lang, slug, item_id) values (old.lang, old.slug, old.item_id)
		on conflict (lang, slug) do update set item_id = excluded.item_id;
	end if;
	-- The history says what people did: the machine only follows them.
	if new.translated_at is distinct from old.translated_at then
		return null;
	end if;
	if new_fields <> old_fields then
		insert into public.revisions (item_id, author, kind, lang, before, after)
		values (new.item_id, auth.uid(), 'text_edited', new.lang, old_fields, new_fields);
	end if;
	-- Renaming one's own page renames the account shown next to messages.
	if new.title <> old.title and new.title !~ '@' then
		update public.profiles set display_name = new.title
		where item_id = new.item_id and id = auth.uid();
	end if;
	return null;
end
$$;

-- What the site calls --------------------------------------------------------

create function public.claim_translation() returns jsonb
language sql security invoker set search_path = '' as $$
	select private.claim_translation()
$$;

create function public.save_translation(
	kind text, target uuid, lang text, source_at timestamptz, fields jsonb
) returns boolean
language sql security invoker set search_path = '' as $$
	select private.save_translation(kind, target, lang, source_at, fields)
$$;

revoke all on function
	private.waiting_translations(uuid), private.claim_translation(),
	private.save_translation(text, uuid, text, timestamptz, jsonb),
	public.claim_translation(), public.save_translation(text, uuid, text, timestamptz, jsonb)
	from public, anon, authenticated;
grant execute on function
	private.claim_translation(), private.save_translation(text, uuid, text, timestamptz, jsonb),
	public.claim_translation(), public.save_translation(text, uuid, text, timestamptz, jsonb)
	to authenticated;
