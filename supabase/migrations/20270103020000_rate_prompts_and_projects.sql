-- People rate prompts and projects. What is open to everyone is public. What is meant for
-- verified experts stays between its author and them: these tables are closed to the API, and
-- the functions below decide what each person may read.

-- The addresses of the new pages.
create or replace function private.reserved_slugs() returns text[]
language sql immutable parallel safe set search_path = '' as $$
	select array[
		'demandes', 'requests', 'chantiers', 'group-builds', 'projets', 'projects', 'ressources', 'resources', 'standards',
		'personnes', 'people', 'communautes', 'communities', 'espaces', 'spaces', 'ajouter', 'add', 'recherche', 'search',
		'modifications', 'changes', 'nouveautes', 'news', 'connexion', 'sign-in', 'a-propos', 'about',
		'feuille-de-route', 'roadmap', 'confidentialite', 'privacy', 'conditions', 'terms',
		'historique', 'history', 'modifier', 'edit', 'manques', 'missing', 'gens', 'changements',
		'fr', 'en', 'actions', 'admin', 'api', 'assets', 'auth', 'demo', 'drawings', 'photos',
		'we-rate-your-prompts', 'we-rate-your-projects', 'pro',
		'favicon.ico', 'index', 'new', 'nouveau', 'robots.txt', 'sitemap.xml'
	]
$$;

-- A translation as the site writes it: one text, in one of the two languages of the site.
create function private.is_translation(value jsonb, field text) returns boolean
language sql immutable set search_path = '' as $$
	select value is null or coalesce(jsonb_typeof(value) = 'object' and value ->> 'to' in ('fr', 'en')
		and jsonb_typeof(value -> field) = 'string', false)
$$;

create table private.prompts (
	id uuid primary key default gen_random_uuid(),
	author uuid not null references public.profiles on delete cascade,
	-- Everyone: a public page. Experts: private, for the people who have the Pro offer.
	audience text not null check (audience in ('everyone', 'experts')),
	lang public.writing_lang not null,
	title text not null check (char_length(title) between 1 and 80 and title ~ '\S'),
	body text not null check (char_length(body) between 1 and 8000 and body ~ '\S'),
	tags text[] not null default '{}' check (cardinality(tags) <= 3 and array_position(tags, null) is null),
	-- Files stay with the author until they share them with the people who read the prompt.
	shares_files boolean not null default false,
	-- The title in the other language of the site: {"to":"en","title":"…"}.
	translated jsonb check (octet_length(translated::text) <= 1000 and private.is_translation(translated, 'title')),
	created_at timestamptz not null default now(),
	edited_at timestamptz
);
create index prompts_by_author on private.prompts (author, created_at desc);
create index prompts_by_date on private.prompts (created_at desc) where audience = 'everyone';
create index prompts_by_tag on private.prompts using gin (tags);

create table private.prompt_files (
	id uuid primary key default gen_random_uuid(),
	prompt_id uuid not null references private.prompts on delete cascade,
	name text not null check (char_length(name) between 1 and 120),
	size bigint not null check (size between 1 and 52428800),
	-- False until the whole file is in the storage.
	stored boolean not null default false,
	created_at timestamptz not null default now()
);
create index prompt_files_by_prompt on private.prompt_files (prompt_id, created_at);

-- A project whose team asked for reviews.
create table private.review_calls (
	item_id uuid primary key references public.items on delete cascade,
	person uuid not null references public.profiles on delete cascade,
	created_at timestamptz not null default now()
);

create table private.ratings (
	id uuid primary key default gen_random_uuid(),
	prompt_id uuid references private.prompts on delete cascade,
	item_id uuid references public.items on delete cascade,
	author uuid not null references public.profiles on delete cascade,
	stars smallint check (stars between 1 and 5),
	body text not null default '' check (char_length(body) <= 2000),
	lang public.writing_lang not null,
	translated jsonb check (octet_length(translated::text) <= 20000 and private.is_translation(translated, 'body')),
	-- Written by a verified expert for someone who has Pro. Private, unless its owner shares it
	-- with the other people who have Pro.
	expert boolean not null default false,
	shown boolean not null default false,
	created_at timestamptz not null default now(),
	edited_at timestamptz,
	check ((prompt_id is null) <> (item_id is null)),
	check (stars is not null or body ~ '\S'),
	check (expert or not shown),
	unique (prompt_id, author),
	unique (item_id, author)
);
create index ratings_by_author on private.ratings (author, created_at);

-- Who has the Pro offer, and who asked for it. Nothing on the site adds a line to the first one yet.
create table private.pro_accounts (
	person uuid primary key references public.profiles on delete cascade,
	since timestamptz not null default now()
);
create table private.pro_requests (
	person uuid primary key references public.profiles on delete cascade,
	expertise text not null default '' check (char_length(expertise) <= 120),
	projects uuid[] not null default '{}' check (cardinality(projects) <= 20),
	created_at timestamptz not null default now()
);

-- The sessions of an account go away when it signs out: the daily task keeps the last date.
create table private.author_visits (
	person uuid primary key references public.profiles on delete cascade,
	at timestamptz not null
);

alter table private.author_visits enable row level security;
alter table private.prompts enable row level security;
alter table private.prompt_files enable row level security;
alter table private.review_calls enable row level security;
alter table private.ratings enable row level security;
alter table private.pro_accounts enable row level security;
alter table private.pro_requests enable row level security;
revoke all on private.prompts, private.prompt_files, private.review_calls, private.ratings,
	private.pro_accounts, private.pro_requests, private.author_visits from public, anon, authenticated;

-- Who may do what ----------------------------------------------------------------

create function private.is_pro(account uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (select from private.pro_accounts where person = account)
$$;

-- A verified account with a published opinion, whose field was confirmed by a superadmin.
create function private.is_expert(account uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select coalesce((select jsonb_array_length(private.expert_badges(p.item_id)) > 0
		from public.profiles p where p.id = account), false)
$$;

create function private.reads_prompt(prompt private.prompts, reader uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select prompt.audience = 'everyone' or coalesce(prompt.author = reader, false)
		or (private.is_pro(prompt.author) and private.is_expert(reader))
		-- Showing a review of a prompt also shows the prompt it is about, to people who have Pro.
		or (private.is_pro(reader) and exists (select from private.ratings r where r.prompt_id = prompt.id and r.shown))
$$;

-- The author of an expert review, the person who asked for it, and once shared, those who have Pro.
create function private.reads_rating(rating private.ratings, owner boolean, reader uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select not rating.expert or owner or coalesce(rating.author = reader, false)
		or (rating.shown and private.is_pro(reader))
$$;

create function private.rating_view(rating private.ratings, reader uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
	select jsonb_build_object('id', rating.id, 'by', rating.author, 'stars', rating.stars, 'body', rating.body,
		'lang', rating.lang, 'translated', rating.translated, 'expert', rating.expert, 'shown', rating.shown,
		'at', rating.created_at, 'edited', rating.edited_at is not null, 'mine', coalesce(rating.author = reader, false))
$$;

-- Prompts ------------------------------------------------------------------------

create function private.prompt_card(prompt private.prompts, reader uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
	select jsonb_build_object('id', prompt.id, 'by', prompt.author, 'audience', prompt.audience, 'lang', prompt.lang,
		'title', prompt.title, 'translated', prompt.translated, 'tags', prompt.tags, 'at', prompt.created_at,
		'excerpt', left(prompt.body, 240),
		'count', (select count(*) from private.ratings r where r.prompt_id = prompt.id
			and private.reads_rating(r, coalesce(prompt.author = reader, false), reader)),
		'average', (select round(avg(r.stars), 2) from private.ratings r where r.prompt_id = prompt.id
			and private.reads_rating(r, coalesce(prompt.author = reader, false), reader)))
$$;

-- Newest first: the prompts of one person, of some topics, or all the ones this reader may open.
create function private.list_prompts(topics text[], own boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
	select coalesce(jsonb_agg(private.prompt_card(found, private.active_profile()) order by found.created_at desc), '[]')
	from (
		select p.* from private.prompts p
		where case when own then p.author = private.active_profile()
			else p.audience = 'everyone' or (p.author <> private.active_profile() and private.reads_prompt(p, private.active_profile())) end
			and (topics is null or p.tags && topics)
		order by p.created_at desc limit 100
	) found
$$;

create function private.read_prompt(prompt uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
	me uuid := private.active_profile();
	p private.prompts;
	mine boolean;
begin
	select * into p from private.prompts where id = prompt;
	if not found or not private.reads_prompt(p, me) then return null; end if;
	mine := coalesce(p.author = me, false);
	return private.prompt_card(p, me) || jsonb_build_object(
		'body', p.body, 'edited', p.edited_at is not null, 'sharesFiles', p.shares_files, 'mine', mine,
		'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'size', f.size) order by f.created_at, f.id), '[]')
			from private.prompt_files f where f.prompt_id = p.id and f.stored and (mine or p.shares_files)),
		'ratings', (select coalesce(jsonb_agg(private.rating_view(r, me) order by r.created_at), '[]')
			from private.ratings r where r.prompt_id = p.id and private.reads_rating(r, mine, me))
	);
end
$$;

-- What the files of a prompt may weigh. Supabase refuses a file over 50 MB.
-- What a file really weighs, whatever was announced.
create function private.stored_size(file private.prompt_files) returns bigint
language sql stable security definer set search_path = '' as $$
	select greatest(file.size, (select (o.metadata ->> 'size')::bigint from storage.objects o
		where o.bucket_id = 'prompt-files' and o.name = file.prompt_id || '/' || file.id))
$$;
create function private.has_objects(prompt uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (select from storage.objects o join private.prompt_files f on o.name = f.prompt_id || '/' || f.id
		where o.bucket_id = 'prompt-files' and f.prompt_id = prompt)
$$;

create function private.check_files(prompt private.prompts) returns void
language plpgsql security definer set search_path = '' as $$
declare
	pro boolean := prompt.audience = 'experts';
	n bigint;
	here bigint;
	everywhere bigint;
begin
	select count(*), coalesce(sum(private.stored_size(f)), 0) into n, here from private.prompt_files f where f.prompt_id = prompt.id;
	select coalesce(sum(private.stored_size(f)), 0) into everywhere from private.prompt_files f join private.prompts p on p.id = f.prompt_id
		where p.author = prompt.author and p.audience = prompt.audience;
	if n > (case when pro then 10 else 3 end) then
		perform private.refuse(case when pro then 'error.files.many_pro' else 'error.files.many' end);
	end if;
	if pro and here > 104857600 then perform private.refuse('error.files.heavy_pro'); end if;
	if everywhere > (case when pro then 1073741824 else 10485760 end) then
		perform private.refuse(case when pro then 'error.files.total_pro' else 'error.files.heavy' end);
	end if;
end
$$;

-- Writes a prompt, or changes one's own.
create function private.save_prompt(target uuid, entry jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.active_profile();
	p private.prompts;
	was text;
begin
	if me is null then perform private.refuse('error.signed_out'); end if;
	-- One person's changes wait for each other, so that no limit is passed twice at once.
	perform 1 from public.profiles where id = me for update;
	if exists (select from jsonb_array_elements_text(entry -> 'tags') t where t is null or t !~ '^(Q[1-9][0-9]{0,11}|k:.{1,20})$') then
		perform private.refuse('error.tags.unknown');
	end if;
	if target is null then
		if (select count(*) from private.prompts where author = me and created_at > now() - interval '1 day') >= 20 then
			perform private.refuse('error.too_fast');
		end if;
		insert into private.prompts (author, audience, lang, title, body, tags, shares_files, translated)
		values (me, entry ->> 'audience', entry ->> 'lang', entry ->> 'title', entry ->> 'body',
			array(select jsonb_array_elements_text(entry -> 'tags')), coalesce((entry ->> 'sharesFiles')::boolean, false),
			nullif(entry -> 'translated', 'null')) returning * into p;
	else
		select audience into was from private.prompts where id = target and author = me;
		update private.prompts set audience = entry ->> 'audience', lang = entry ->> 'lang', title = entry ->> 'title',
			body = entry ->> 'body', tags = array(select jsonb_array_elements_text(entry -> 'tags')),
			shares_files = coalesce((entry ->> 'sharesFiles')::boolean, false), translated = nullif(entry -> 'translated', 'null'),
			edited_at = now()
		where id = target and author = me returning * into p;
		if not found then perform private.refuse('error.edit.not_yours'); end if;
		perform private.check_files(p);
	end if;
	if p.audience = 'experts' and was is distinct from 'experts' then insert into private.pro_requests (person) values (me) on conflict do nothing; end if;
	return p.id;
end
$$;

-- The author removes the files from the storage first. What a superadmin leaves there is cleaned later.
create function private.delete_prompt(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
	perform 1 from public.profiles where id = private.active_profile() for update;
	if exists (select from private.prompts where id = target and author = private.active_profile()) and private.has_objects(target) then
		perform private.refuse('error.files.remove');
	end if;
	delete from private.prompts where id = target and (author = private.active_profile() or (audience = 'everyone' and private.is_superadmin()));
	if not found then perform private.refuse('error.edit.not_yours'); end if;
end
$$;

-- Files --------------------------------------------------------------------------

create function private.open_prompt_file(target uuid, file_name text, bytes bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.active_profile();
	p private.prompts;
	made uuid;
begin
	if me is null then perform private.refuse('error.signed_out'); end if;
	perform 1 from public.profiles where id = me for update;
	select * into p from private.prompts where id = target and author = me;
	if not found then perform private.refuse('error.edit.not_yours'); end if;
	-- An upload that stopped halfway no longer counts.
	delete from private.prompt_files f using private.prompts q where q.id = f.prompt_id and q.author = me
		and not f.stored and f.created_at < now() - interval '15 minutes'
		and not exists (select from storage.objects o where o.bucket_id = 'prompt-files' and o.name = f.prompt_id || '/' || f.id);
	-- The site sends files one by one. Many at once would all pass before any of them is weighed.
	if (select count(*) from private.prompt_files f join private.prompts q on q.id = f.prompt_id where q.author = me and not f.stored) >= 5 then
		perform private.refuse('error.too_fast');
	end if;
	if bytes is null or bytes < 1 then perform private.refuse('error.files.empty'); end if;
	if bytes > 52428800 then perform private.refuse('error.files.one'); end if;
	if file_name is null or file_name !~* '\.(png|jpe?g|webp|gif|pdf|txt|md|csv|json|docx|xlsx|pptx|odt|ods|odp)$' or file_name ~ '[/\\[:cntrl:]]' then
		perform private.refuse('error.files.type');
	end if;
	insert into private.prompt_files (prompt_id, name, size) values (p.id, right(file_name, 120), bytes) returning id into made;
	perform private.check_files(p);
	-- The storage of the whole site has a limit too.
	perform pg_advisory_xact_lock(hashtext('prompt-files'));
	if (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o where o.bucket_id = 'prompt-files')
		+ (select coalesce(sum(f.size), 0) from private.prompt_files f where not exists (
			select from storage.objects o where o.bucket_id = 'prompt-files' and o.name = f.prompt_id || '/' || f.id
		)) > 800000000 then perform private.refuse('error.files.full'); end if;
	return made;
end
$$;

-- Only what really arrived, with the size that was announced, can be read.
create function private.close_prompt_file(file uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
	update private.prompt_files f set stored = true from private.prompts p, storage.objects o
	where f.id = file and p.id = f.prompt_id and p.author = private.active_profile()
		and o.bucket_id = 'prompt-files' and o.name = p.id || '/' || f.id and (o.metadata ->> 'size')::bigint = f.size;
	if not found then perform private.refuse('error.files.lost'); end if;
end
$$;

-- The storage lets go of the file first. Until then, it still counts.
create function private.drop_prompt_file(file uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
	delete from private.prompt_files f using private.prompts p
	where f.id = file and p.id = f.prompt_id and p.author = private.active_profile()
		and not exists (select from storage.objects o where o.bucket_id = 'prompt-files' and o.name = f.prompt_id || '/' || f.id);
	if not found then perform private.refuse('error.files.remove'); end if;
end
$$;

-- Every file of one's prompts, or of one of them, as the storage names it.
create function private.my_prompt_files(target uuid) returns text[]
language sql stable security definer set search_path = '' as $$
	select array(select p.id || '/' || f.id from private.prompt_files f join private.prompts p on p.id = f.prompt_id
		where p.author = private.active_profile() and (target is null or p.id = target))
$$;

create function private.may_send_file(path text) returns boolean
language sql stable security definer set search_path = '' as $$
	-- Announcing a small file then sending a large one gains nothing: what is already there is weighed again.
	select exists (select from private.prompt_files f join private.prompts p on p.id = f.prompt_id
		where path = p.id || '/' || f.id and p.author = private.active_profile() and not f.stored
			and f.size + (
				select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o
				join private.prompt_files g on o.name = g.prompt_id || '/' || g.id
				join private.prompts q on q.id = g.prompt_id
				where o.bucket_id = 'prompt-files' and q.author = p.author and q.audience = p.audience
			) <= (case when p.audience = 'experts' then 1073741824 else 10485760 end)
			and f.size + (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o
				where o.bucket_id = 'prompt-files') <= 800000000)
$$;
create function private.may_read_file(path text) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (select from private.prompt_files f join private.prompts p on p.id = f.prompt_id
		where path = p.id || '/' || f.id and (p.author = private.active_profile()
			or (f.stored and p.shares_files and private.reads_prompt(p, private.active_profile()))))
$$;
create function private.may_drop_file(path text) returns boolean
language sql stable security definer set search_path = '' as $$
	select path = any (private.my_prompt_files(null)) or (private.is_superadmin() and not exists (
		select from private.prompt_files f where path = f.prompt_id || '/' || f.id))
$$;
-- What the storage still holds after a prompt is gone. Nobody can read it: a superadmin's visit only clears it.
create function private.lost_files() returns text[]
language sql stable security definer set search_path = '' as $$
	select case when private.is_superadmin() then array(
		select o.name from storage.objects o where o.bucket_id = 'prompt-files'
			and not exists (select from private.prompt_files f where o.name = f.prompt_id || '/' || f.id) limit 100
	) else '{}' end
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('prompt-files', 'prompt-files', false, 52428800, array['application/octet-stream']) on conflict (id) do nothing;
create policy "Authors send the files they announced" on storage.objects for insert to authenticated
	with check (bucket_id = 'prompt-files' and private.may_send_file(name));
create policy "People read the files of the prompts they may read" on storage.objects for select to anon, authenticated
	using (bucket_id = 'prompt-files' and (private.may_read_file(name)
		-- Deleting asks for both rights. Nothing else lets a superadmin see what was private.
		or (storage.allow_only_operation('storage.object.delete_many') and private.may_drop_file(name))));
create policy "Authors remove their files" on storage.objects for delete to authenticated
	using (bucket_id = 'prompt-files' and private.may_drop_file(name));

-- Ratings ------------------------------------------------------------------------

-- Opens or closes the reviews of a project. What was written stays.
create function private.call_reviews(work uuid, wanted boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
	-- The team asks for reviews. Whoever manages the page may also stop them.
	if private.active_profile() is null or not (private.is_maintainer(work) or (not wanted and private.may_manage(work))) or not exists (
		select from public.items where id = work and type = 'project' and not is_missing and status = 'published'
	) then perform private.refuse('error.edit.not_yours'); end if;
	if wanted then
		insert into private.review_calls (item_id, person) values (work, auth.uid())
			-- Someone who has Pro brings it to the project.
			on conflict (item_id) do update set person = excluded.person
			where private.is_pro(excluded.person) and not private.is_pro(review_calls.person);
	else
		delete from private.review_calls where item_id = work;
	end if;
end
$$;

create function private.item_ratings(work uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
	select jsonb_build_object(
		'open', exists (select from private.review_calls c where c.item_id = work),
		'asksExpert', private.is_expert(private.active_profile()) and exists (
			select from private.review_calls c where c.item_id = work and private.is_pro(c.person)),
		'ratings', (select coalesce(jsonb_agg(private.rating_view(r, private.active_profile()) order by r.created_at), '[]')
			from private.ratings r join public.items i on i.id = r.item_id
			where r.item_id = work and i.status = 'published'
				and private.reads_rating(r, private.active_profile() is not null and private.is_maintainer(work), private.active_profile()))
	)
$$;

-- The projects that wait for reviews, newest call first, with what everyone may count.
create function private.reviewed_projects() returns jsonb
language sql stable security definer set search_path = '' as $$
	select coalesce(jsonb_agg(jsonb_build_object('id', c.item_id, 'count', n.total, 'average', n.average) order by c.created_at desc), '[]')
	from private.review_calls c join public.items i on i.id = c.item_id and i.status = 'published'
	cross join lateral (
		select count(*) as total, round(avg(r.stars), 2) as average from private.ratings r where r.item_id = c.item_id and not r.expert
	) n
$$;

-- One rating for each person, which they can change.
create function private.rate(prompt uuid, work uuid, entry jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.active_profile();
	p private.prompts;
	call private.review_calls;
	said text := btrim(coalesce(entry ->> 'body', ''));
	note smallint := (entry ->> 'stars')::smallint;
	by_expert boolean;
	made uuid;
begin
	if me is null then perform private.refuse('error.signed_out'); end if;
	if note is null and said !~ '\S' then perform private.refuse('error.rating.empty'); end if;
	if (select count(*) from private.ratings where author = me and created_at > now() - interval '1 minute') >= 6 then
		perform private.refuse('error.too_fast');
	end if;
	if prompt is not null then
		select * into p from private.prompts where id = prompt for share;
		if not found or not private.reads_prompt(p, me) then perform private.refuse('error.item.unknown'); end if;
		if p.author = me then perform private.refuse('error.rating.own'); end if;
		by_expert := p.audience = 'experts';
		if by_expert and not (private.is_expert(me) and private.is_pro(p.author)) then perform private.refuse('error.item.unknown'); end if;
	else
		select c.* into call from private.review_calls c join public.items i on i.id = c.item_id and i.status = 'published'
			where c.item_id = work for share of c;
		if not found then perform private.refuse('error.rating.closed'); end if;
		if private.is_on_team(work, me) then perform private.refuse('error.rating.own'); end if;
		by_expert := private.is_pro(call.person) and private.is_expert(me);
	end if;
	-- The page said that this review would be private. One that already is stays so.
	if coalesce((entry ->> 'expert')::boolean, false) and not by_expert and not exists (select from private.ratings r
		where r.author = me and r.expert and ((rate.prompt is not null and r.prompt_id = rate.prompt) or (rate.prompt is null and r.item_id = work))) then perform private.refuse('error.rating.changed'); end if;
	update private.ratings set stars = note, body = said, lang = entry ->> 'lang', translated = nullif(entry -> 'translated', 'null'), edited_at = now(),
		-- A private review never becomes public, and what is written for someone who has Pro is private.
		expert = ratings.expert or by_expert
		where author = me and ((rate.prompt is not null and prompt_id = rate.prompt) or (rate.prompt is null and item_id = work)) returning id into made;
	if not found then
		insert into private.ratings (prompt_id, item_id, author, stars, body, lang, translated, expert)
		values (rate.prompt, case when rate.prompt is null then work end, me, note, said, entry ->> 'lang', nullif(entry -> 'translated', 'null'), by_expert)
		returning id into made;
	end if;
	return made;
end
$$;

-- Taken back by its author, or removed by a superadmin when everyone can read it.
create function private.unrate(rating uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
	delete from private.ratings where id = rating and (author = private.active_profile() or (not expert and private.is_superadmin()));
	if not found then perform private.refuse('error.edit.not_yours'); end if;
end
$$;

-- The person who asked for an expert review decides whether the others who have Pro may read it.
create function private.share_rating(rating uuid, wanted boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
	update private.ratings r set shown = coalesce(wanted, false) where r.id = rating and r.expert and private.active_profile() is not null and (
		exists (select from private.prompts p where p.id = r.prompt_id and p.author = auth.uid())
		or (r.item_id is not null and private.is_maintainer(r.item_id))
	);
	if not found then perform private.refuse('error.edit.not_yours'); end if;
end
$$;

-- What others wrote about one's prompts and projects.
create function private.rating_news() returns table (id uuid, by_name text, stamp timestamptz, prompt uuid, title text, work uuid)
language sql stable security definer set search_path = '' as $$
	select r.id, a.display_name, r.created_at, r.prompt_id, r.title, r.item_id from (
		select r.*, p.title from private.prompts p join private.ratings r on r.prompt_id = p.id where p.author = private.active_profile()
		union all
		select r.*, '' from public.item_maintainers m join public.items i on i.id = m.item_id and i.status = 'published'
			join private.ratings r on r.item_id = i.id where m.profile_id = private.active_profile()
	) r join public.profiles a on a.id = r.author
	where r.author <> private.active_profile()
	order by r.created_at desc limit 50
$$;

-- The Pro offer ------------------------------------------------------------------

-- Joining twice only changes the answers. Left out, an answer stays as it was.
create function private.request_pro(need text, works uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.active_profile();
begin
	if me is null then perform private.refuse('error.signed_out'); end if;
	if char_length(need) > 120 then perform private.refuse('error.choice'); end if;
	if exists (select from unnest(works) w where not exists (
		select from public.item_maintainers m where m.item_id = w and m.profile_id = me
	)) then perform private.refuse('error.edit.not_yours'); end if;
	insert into private.pro_requests (person, expertise, projects) values (me, coalesce(btrim(need), ''), coalesce(works, '{}'))
	on conflict (person) do update set expertise = coalesce(btrim(need), pro_requests.expertise), projects = coalesce(works, pro_requests.projects);
end
$$;

create function private.leave_pro() returns void
language sql security definer set search_path = '' as $$
	delete from private.pro_requests where person = private.active_profile()
$$;

create function private.my_pro() returns jsonb
language sql stable security definer set search_path = '' as $$
	select jsonb_build_object('expertise', r.expertise, 'projects', r.projects) from private.pro_requests r where r.person = private.active_profile()
$$;

-- Who is waiting, for superadmins. The prompts themselves stay private: only their number is given.
create function private.pro_waitlist() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
	if not private.is_superadmin() then perform private.refuse('error.edit.not_yours'); end if;
	return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'page', p.item_id, 'name', p.display_name, 'email', u.email,
		'expertise', r.expertise, 'projects', r.projects, 'at', r.created_at,
		'prompts', (select count(*) from private.prompts q where q.author = p.id and q.audience = 'experts')
	) order by r.created_at), '[]') from private.pro_requests r join public.profiles p on p.id = r.person join auth.users u on u.id = p.id);
end
$$;

-- Prompts do not outlive a year without a visit from their author.
create function private.retire_prompts() returns void
language plpgsql security definer set search_path = '' as $$
begin
	insert into private.author_visits (person, at)
	select u.id, v.at from auth.users u cross join lateral (select greatest(u.last_sign_in_at, max(s.created_at), max(s.updated_at),
		max(s.refreshed_at) at time zone 'UTC') as at from auth.sessions s where s.user_id = u.id) v
	where v.at is not null and exists (select from private.prompts p where p.author = u.id)
	on conflict (person) do update set at = greatest(author_visits.at, excluded.at);
	delete from private.prompts p where greatest(p.created_at, p.edited_at,
		(select v.at from private.author_visits v where v.person = p.author)) < now() - interval '1 year';
	delete from private.prompt_files f where not f.stored and f.created_at < now() - interval '1 day'
		and not exists (select from storage.objects o where o.bucket_id = 'prompt-files' and o.name = f.prompt_id || '/' || f.id);
end
$$;

-- What the API may call ----------------------------------------------------------

create function public.list_prompts(topics text[], own boolean) returns jsonb language sql stable security invoker set search_path = '' as $$ select private.list_prompts(topics, own) $$;
create function public.read_prompt(prompt uuid) returns jsonb language sql stable security invoker set search_path = '' as $$ select private.read_prompt(prompt) $$;
create function public.item_ratings(work uuid) returns jsonb language sql stable security invoker set search_path = '' as $$ select private.item_ratings(work) $$;
create function public.reviewed_projects() returns jsonb language sql stable security invoker set search_path = '' as $$ select private.reviewed_projects() $$;
create function public.save_prompt(target uuid, entry jsonb) returns uuid language sql security invoker set search_path = '' as $$ select private.save_prompt(target, entry) $$;
create function public.delete_prompt(target uuid) returns void language sql security invoker set search_path = '' as $$ select private.delete_prompt(target) $$;
create function public.open_prompt_file(target uuid, file_name text, bytes bigint) returns uuid language sql security invoker set search_path = '' as $$ select private.open_prompt_file(target, file_name, bytes) $$;
create function public.close_prompt_file(file uuid) returns void language sql security invoker set search_path = '' as $$ select private.close_prompt_file(file) $$;
create function public.drop_prompt_file(file uuid) returns void language sql security invoker set search_path = '' as $$ select private.drop_prompt_file(file) $$;
create function public.my_prompt_files(target uuid) returns text[] language sql stable security invoker set search_path = '' as $$ select private.my_prompt_files(target) $$;
create function public.lost_files() returns text[] language sql stable security invoker set search_path = '' as $$ select private.lost_files() $$;
create function public.call_reviews(work uuid, wanted boolean) returns void language sql security invoker set search_path = '' as $$ select private.call_reviews(work, wanted) $$;
create function public.rate(prompt uuid, work uuid, entry jsonb) returns uuid language sql security invoker set search_path = '' as $$ select private.rate(prompt, work, entry) $$;
create function public.unrate(rating uuid) returns void language sql security invoker set search_path = '' as $$ select private.unrate(rating) $$;
create function public.share_rating(rating uuid, wanted boolean) returns void language sql security invoker set search_path = '' as $$ select private.share_rating(rating, wanted) $$;
create function public.rating_news() returns setof jsonb language sql stable security invoker set search_path = '' as $$ select to_jsonb(n) from private.rating_news() n $$;
create function public.request_pro(need text, works uuid[]) returns void language sql security invoker set search_path = '' as $$ select private.request_pro(need, works) $$;
create function public.leave_pro() returns void language sql security invoker set search_path = '' as $$ select private.leave_pro() $$;
create function public.my_pro() returns jsonb language sql stable security invoker set search_path = '' as $$ select private.my_pro() $$;
create function public.pro_waitlist() returns jsonb language sql stable security invoker set search_path = '' as $$ select private.pro_waitlist() $$;

revoke all on function
	private.is_pro(uuid), private.is_expert(uuid), private.reads_prompt(private.prompts, uuid),
	private.reads_rating(private.ratings, boolean, uuid), private.rating_view(private.ratings, uuid),
	private.prompt_card(private.prompts, uuid), private.check_files(private.prompts), private.retire_prompts(),
	private.is_translation(jsonb, text), private.stored_size(private.prompt_files), private.has_objects(uuid),
	private.list_prompts(text[], boolean), public.list_prompts(text[], boolean),
	private.read_prompt(uuid), public.read_prompt(uuid), private.item_ratings(uuid), public.item_ratings(uuid),
	private.reviewed_projects(), public.reviewed_projects(), private.may_read_file(text), private.may_drop_file(text),
	private.may_send_file(text), private.save_prompt(uuid, jsonb), public.save_prompt(uuid, jsonb),
	private.delete_prompt(uuid), public.delete_prompt(uuid), private.open_prompt_file(uuid, text, bigint),
	public.open_prompt_file(uuid, text, bigint), private.close_prompt_file(uuid), public.close_prompt_file(uuid),
	private.drop_prompt_file(uuid), public.drop_prompt_file(uuid), private.my_prompt_files(uuid), public.my_prompt_files(uuid),
	private.lost_files(), public.lost_files(), private.call_reviews(uuid, boolean), public.call_reviews(uuid, boolean),
	private.rate(uuid, uuid, jsonb), public.rate(uuid, uuid, jsonb), private.unrate(uuid), public.unrate(uuid),
	private.share_rating(uuid, boolean), public.share_rating(uuid, boolean), private.rating_news(), public.rating_news(),
	private.request_pro(text, uuid[]), public.request_pro(text, uuid[]), private.leave_pro(), public.leave_pro(),
	private.my_pro(), public.my_pro(), private.pro_waitlist(), public.pro_waitlist()
from public, anon, authenticated;
grant execute on function
	private.list_prompts(text[], boolean), public.list_prompts(text[], boolean),
	private.read_prompt(uuid), public.read_prompt(uuid), private.item_ratings(uuid), public.item_ratings(uuid),
	private.reviewed_projects(), public.reviewed_projects(), private.may_read_file(text), private.may_drop_file(text)
to anon, authenticated;
grant execute on function
	private.may_send_file(text), private.save_prompt(uuid, jsonb), public.save_prompt(uuid, jsonb),
	private.delete_prompt(uuid), public.delete_prompt(uuid), private.open_prompt_file(uuid, text, bigint),
	public.open_prompt_file(uuid, text, bigint), private.close_prompt_file(uuid), public.close_prompt_file(uuid),
	private.drop_prompt_file(uuid), public.drop_prompt_file(uuid), private.my_prompt_files(uuid), public.my_prompt_files(uuid),
	private.lost_files(), public.lost_files(), private.call_reviews(uuid, boolean), public.call_reviews(uuid, boolean),
	private.rate(uuid, uuid, jsonb), public.rate(uuid, uuid, jsonb), private.unrate(uuid), public.unrate(uuid),
	private.share_rating(uuid, boolean), public.share_rating(uuid, boolean), private.rating_news(), public.rating_news(),
	private.request_pro(text, uuid[]), public.request_pro(text, uuid[]), private.leave_pro(), public.leave_pro(),
	private.my_pro(), public.my_pro(), private.pro_waitlist(), public.pro_waitlist()
to authenticated;

create or replace function public.unread_news() returns integer
language sql stable security invoker set search_path = '' as $$
	select (select count(*) from private.team_invitations())::integer +
		(select count(*) from private.expert_news() n where n.stamp > private.news_seen_at())::integer +
		(select count(*) from private.rating_news() n where n.stamp > private.news_seen_at())::integer +
		count(*)::integer from private.feed_entries(100) entry where entry.stamp > private.news_seen_at()
$$;

-- An account leaves with its files: the site removes them from the storage first.
create or replace function private.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.account_to_delete();
begin
	if exists (select from storage.objects o where (o.bucket_id = 'avatars' and o.name like me || '/%')
		or (o.bucket_id = 'prompt-files' and o.name = any (private.my_prompt_files(null)))) then
		perform private.refuse('error.account.delete');
	end if;
	-- The existing farewell trigger removes the person's page. Other posts lose their author.
	delete from auth.users where id = me;
	if not found then perform private.refuse('error.signed_out'); end if;
end
$$;

-- The databases of the tests have no scheduler.
do $$
begin
	if exists (select 1 from pg_extension where extname = 'pg_cron') then
		perform cron.schedule('retire-prompts', '41 4 * * *', 'select private.retire_prompts()');
	end if;
end
$$;
