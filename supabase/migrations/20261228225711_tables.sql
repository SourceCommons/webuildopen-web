-- We Build Open: tables, constraints and indexes.
-- Access rules are in the next file, functions called by the site in the third.

create schema if not exists extensions;
create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Helpers live here. This schema is not exposed by the API.
create schema private;

-- Text helpers ---------------------------------------------------------------

create text search configuration private.french (copy = pg_catalog.french);
alter text search configuration private.french
	alter mapping for hword, hword_part, word with extensions.unaccent, pg_catalog.french_stem;
create text search configuration private.english (copy = pg_catalog.english);
alter text search configuration private.english
	alter mapping for hword, hword_part, word with extensions.unaccent, pg_catalog.english_stem;
create text search configuration private.plain (copy = pg_catalog.simple);
alter text search configuration private.plain
	alter mapping for hword, hword_part, word with extensions.unaccent, pg_catalog.simple;

create function private.text_config(lang text) returns regconfig
language sql immutable parallel safe set search_path = '' as $$
	select case lang
		when 'fr' then 'private.french'::regconfig
		when 'en' then 'private.english'::regconfig
		else 'private.plain'::regconfig
	end
$$;

-- Lowercase, without accents. Immutable because the dictionary is named.
create function private.fold(value text) returns text
language sql immutable parallel safe strict set search_path = '' as $$
	select lower(extensions.unaccent('extensions.unaccent'::regdictionary, value))
$$;

-- "Lecteur d’arbres" becomes "lecteur-d-arbres", like slugify() in the site.
create function private.slugify(title text) returns text
language sql immutable parallel safe strict set search_path = '' as $$
	select rtrim(
		left(btrim(regexp_replace(private.fold(title), '[^[:alnum:]]+', '-', 'g'), '-'), 80), '-'
	)
$$;

-- Same list as RESERVED_SLUGS in app/lib/i18n/paths.ts. A test compares them.
create function private.reserved_slugs() returns text[]
language sql immutable parallel safe set search_path = '' as $$
	select array[
		'manques', 'missing', 'projets', 'projects', 'ressources', 'resources', 'standards',
		'gens', 'people', 'c', 'ajouter', 'add', 'recherche', 'search', 'changements', 'changes',
		'connexion', 'sign-in', 'a-propos', 'about', 'historique', 'history', 'modifier', 'edit',
		'fr', 'en', 'actions', 'admin', 'api', 'assets', 'auth', 'demo', 'favicon.ico', 'index',
		'new', 'nouveau', 'robots.txt', 'sitemap.xml'
	]
$$;

-- The same address, whatever the "www.", the trailing slash or ".git".
create function private.url_key(url text) returns text
language sql immutable parallel safe strict set search_path = '' as $$
	select regexp_replace(
		regexp_replace(lower(url), '^https://(www\.)?', ''), '(\.git)?/*$', ''
	)
$$;

create domain public.writing_lang as text check (
	value in ('fr', 'en', 'ar', 'de', 'es', 'it', 'ja', 'nl', 'pl', 'pt', 'ro', 'tr', 'uk', 'vi', 'zh')
);
create domain public.site_lang as text check (value in ('fr', 'en'));
create domain public.https_url as text check (
	value ~ '^https://[^[:space:]/@]+(/[^[:space:]]*)?$' and char_length(value) <= 300
);

-- People ---------------------------------------------------------------------

-- No email here, ever: it stays in auth.users, which nobody can read.
create table public.profiles (
	id uuid primary key references auth.users (id) on delete cascade,
	display_name text not null check (char_length(display_name) between 1 and 80 and display_name !~ '@'),
	lang public.writing_lang not null default 'en',
	-- The public page of this person.
	item_id uuid unique,
	created_at timestamptz not null default now()
);

-- Written by hand in the dashboard. No rule lets anyone change it.
create table public.moderators (
	profile_id uuid primary key references public.profiles (id) on delete cascade,
	created_at timestamptz not null default now()
);

-- Items ----------------------------------------------------------------------

create table public.items (
	id uuid primary key default gen_random_uuid(),
	type text not null check (
		type in ('project', 'code', 'data', 'api', 'model', 'standard', 'person', 'organization')
	),
	is_missing boolean not null default false,
	url public.https_url,
	-- Null means unknown, never "open".
	license text check (char_length(license) between 1 and 60),
	status text not null default 'published' check (status in ('published', 'hidden')),
	created_by uuid default auth.uid() references public.profiles (id) on delete set null,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	constraint missing_is_a_resource check (not is_missing or type in ('code', 'data', 'api', 'model')),
	constraint missing_has_no_address check (not is_missing or url is null)
);
create index items_by_kind on public.items (is_missing, type, created_at);
create index items_by_creator on public.items (created_by);
create index items_by_address on public.items (private.url_key(url));

alter table public.profiles
	add constraint profiles_item_id_fkey foreign key (item_id) references public.items (id) on delete set null;

-- One row per item and language. French and English always have a row, so that
-- both addresses exist: it is "pending" until someone translates it.
create table public.item_texts (
	item_id uuid not null references public.items (id) on delete cascade,
	lang public.writing_lang not null,
	provenance text not null check (provenance in ('original', 'automatic', 'reviewed', 'pending')),
	slug text,
	title text not null default '' check (char_length(title) <= 80),
	summary text not null default '' check (char_length(summary) <= 160),
	body text not null default '' check (char_length(body) <= 4000),
	already text not null default '' check (char_length(already) <= 1000),
	todo text not null default '' check (char_length(todo) <= 1000),
	updated_by uuid references public.profiles (id) on delete set null,
	updated_at timestamptz not null default now(),
	search tsvector generated always as (
		setweight(to_tsvector(private.text_config(lang), title), 'A') ||
		setweight(to_tsvector(private.text_config(lang), summary), 'B') ||
		setweight(to_tsvector(private.text_config(lang), body || ' ' || already || ' ' || todo), 'C')
	) stored,
	primary key (item_id, lang),
	constraint slug_for_site_languages check ((slug is not null) = (lang in ('fr', 'en'))),
	constraint pending_is_empty check (
		case when provenance = 'pending'
			then title = '' and summary = '' and body = '' and already = '' and todo = ''
			else title <> ''
		end
	)
);
create unique index item_texts_by_slug on public.item_texts (lang, slug) where slug is not null;
create unique index one_original_per_item on public.item_texts (item_id) where provenance = 'original';
create index item_texts_search on public.item_texts using gin (search);
create index item_texts_title on public.item_texts using gin (private.fold(title) extensions.gin_trgm_ops);

-- Former addresses, answered with a permanent redirect.
create table public.slug_redirects (
	lang public.site_lang not null,
	slug text not null,
	item_id uuid not null references public.items (id) on delete cascade,
	created_at timestamptz not null default now(),
	primary key (lang, slug)
);
create index slug_redirects_by_item on public.slug_redirects (item_id);

-- Who may manage an item. Filled from the "maintained_by" links, never by hand.
create table public.item_maintainers (
	item_id uuid not null references public.items (id) on delete cascade,
	profile_id uuid not null references public.profiles (id) on delete cascade,
	created_at timestamptz not null default now(),
	primary key (item_id, profile_id)
);
create index item_maintainers_by_profile on public.item_maintainers (profile_id);

create table public.links (
	id uuid primary key default gen_random_uuid(),
	from_item uuid not null references public.items (id) on delete cascade,
	verb text not null check (
		verb in ('uses', 'follows', 'needs', 'maintained_by', 'derived_from', 'part_of')
	),
	to_item uuid not null references public.items (id) on delete cascade,
	origin text not null default 'declared' check (origin in ('declared', 'detected', 'confirmed')),
	author uuid default auth.uid() references public.profiles (id) on delete set null,
	created_at timestamptz not null default now(),
	constraint link_leads_elsewhere check (from_item <> to_item),
	constraint link_is_unique unique (from_item, verb, to_item)
);
create index links_by_target on public.links (to_item, verb);
create index links_by_author on public.links (author, created_at);

-- Communities ----------------------------------------------------------------

create table public.communities (
	id text primary key check (id ~ '^[a-z][a-z-]{1,40}$'),
	created_at timestamptz not null default now()
);
create table public.community_texts (
	community_id text not null references public.communities (id) on delete cascade,
	lang public.site_lang not null,
	slug text not null check (slug ~ '^[a-z0-9-]{1,80}$'),
	name text not null check (char_length(name) between 1 and 80),
	primary key (community_id, lang),
	unique (lang, slug)
);
create table public.item_communities (
	item_id uuid not null references public.items (id) on delete cascade,
	community_id text not null references public.communities (id) on delete cascade,
	primary key (item_id, community_id)
);
create index item_communities_by_community on public.item_communities (community_id);

-- Discussions ----------------------------------------------------------------

create table public.messages (
	id uuid primary key default gen_random_uuid(),
	item_id uuid not null references public.items (id) on delete cascade,
	author uuid default auth.uid() references public.profiles (id) on delete set null,
	status text not null default 'published' check (status in ('published', 'hidden')),
	created_at timestamptz not null default now()
);
create index messages_by_item on public.messages (item_id, created_at);
create index messages_by_author on public.messages (author, created_at);

create table public.message_texts (
	message_id uuid not null references public.messages (id) on delete cascade,
	lang public.writing_lang not null,
	provenance text not null check (provenance in ('original', 'automatic', 'reviewed')),
	body text not null check (char_length(body) between 1 and 2000),
	primary key (message_id, lang)
);
create unique index one_original_per_message on public.message_texts (message_id) where provenance = 'original';

create table public.reports (
	id uuid primary key default gen_random_uuid(),
	message_id uuid not null references public.messages (id) on delete cascade,
	reporter uuid not null default auth.uid() references public.profiles (id) on delete cascade,
	reason text not null default '' check (char_length(reason) <= 160),
	created_at timestamptz not null default now(),
	unique (message_id, reporter)
);
create index reports_by_reporter on public.reports (reporter, created_at);

-- History --------------------------------------------------------------------

-- Who changed what and when. Only written by triggers.
create table public.revisions (
	id bigint generated always as identity primary key,
	item_id uuid not null references public.items (id) on delete cascade,
	author uuid references public.profiles (id) on delete set null,
	created_at timestamptz not null default now(),
	kind text not null check (
		kind in ('created', 'text_edited', 'address_edited', 'linked', 'use_confirmed', 'built', 'message_added')
	),
	lang public.writing_lang,
	before jsonb,
	after jsonb,
	verb text,
	other_item uuid references public.items (id) on delete cascade,
	origin text,
	url text
);
create index revisions_by_item on public.revisions (item_id, id desc);
create index revisions_by_other_item on public.revisions (other_item, id desc) where other_item is not null;
create index revisions_by_author on public.revisions (author, created_at);

-- Closed until the next file opens each right.
alter table public.profiles enable row level security;
alter table public.moderators enable row level security;
alter table public.items enable row level security;
alter table public.item_texts enable row level security;
alter table public.slug_redirects enable row level security;
alter table public.item_maintainers enable row level security;
alter table public.links enable row level security;
alter table public.communities enable row level security;
alter table public.community_texts enable row level security;
alter table public.item_communities enable row level security;
alter table public.messages enable row level security;
alter table public.message_texts enable row level security;
alter table public.reports enable row level security;
alter table public.revisions enable row level security;
