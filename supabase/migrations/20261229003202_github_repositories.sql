-- We Build Open: the public GitHub repositories of each person, to pick one from a
-- list instead of typing it. Kept because GitHub only hands over a token at sign-in.
-- The token itself is never kept, and nobody else reads this list.

create table public.github_repositories (
	profile_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
	repositories jsonb not null check (
		jsonb_typeof(repositories) = 'array' and jsonb_array_length(repositories) <= 100
		and char_length(repositories::text) <= 100000
	),
	updated_at timestamptz not null default now()
);
alter table public.github_repositories enable row level security;
revoke all on public.github_repositories from anon, authenticated;
grant select, insert, update, delete on public.github_repositories to authenticated;
create policy "People keep their own list of repositories" on public.github_repositories
	for all to authenticated
	using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));
