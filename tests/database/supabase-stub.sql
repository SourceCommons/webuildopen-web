-- The small part of a Supabase project that the migrations rely on, for tests.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema extensions;
grant usage on schema auth, public to anon, authenticated, service_role;
create table auth.users (
	id uuid primary key default gen_random_uuid(),
	email text,
	email_confirmed_at timestamptz default now(),
	last_sign_in_at timestamptz default now(),
	banned_until timestamptz,
	deleted_at timestamptz,
	raw_app_meta_data jsonb not null default '{}',
	raw_user_meta_data jsonb not null default '{}'
);
create table auth.identities (user_id uuid references auth.users(id) on delete cascade, provider text, identity_data jsonb);
create table auth.sessions (
	id uuid primary key, user_id uuid references auth.users(id) on delete cascade,
	created_at timestamptz default now(), updated_at timestamptz default now(), refreshed_at timestamp
);
create function auth.uid() returns uuid language sql stable as $$
	select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;
create schema storage;
grant usage on schema storage to anon, authenticated, service_role;
create table storage.buckets (
	id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb);
alter table storage.objects enable row level security;
grant all on storage.objects to anon, authenticated;
create function storage.allow_only_operation(expected_operation text) returns boolean language sql stable as $$
	select coalesce(current_setting('storage.operation', true) = expected_operation, false)
$$;
create function storage.foldername(name text) returns text[] language sql immutable as $$
	select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
-- Supabase opens every new table to the API: the migrations must close them.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
