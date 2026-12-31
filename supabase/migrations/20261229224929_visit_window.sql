-- Only an opaque, per-page tag and its expiry are needed to handle concurrent opens.
create table private.recent_visits (
	item_id uuid not null references public.items(id) on delete cascade,
	tag bytea not null,
	expires_at timestamptz not null,
	primary key (item_id, tag)
);
create index recent_visits_expiry on private.recent_visits(expires_at);
alter table private.recent_visits enable row level security;
revoke all on private.recent_visits from public, anon, authenticated;

-- Only the owner of the window function may call the raw increment.
revoke all on function private.visit_page(uuid) from public, anon, authenticated;

create function private.visit_once(page uuid, source_key text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
	opened_at timestamptz := statement_timestamp();
	source_tag bytea;
begin
	if not exists (select 1 from public.items where id=page and status='published' and type not in ('person','organization'))
		then return null; end if;
	if source_key is not null and source_key !~ '^[0-9a-f]{32}$' then return null; end if;
	source_tag := decode(coalesce(source_key, ''), 'hex');

	-- A repeat never pushes back the deadline. Unique insertion also serializes two tabs.
	delete from private.recent_visits where expires_at <= opened_at;
	insert into private.recent_visits(item_id, tag, expires_at)
	values (page, source_tag, opened_at + interval '60 seconds')
	on conflict (item_id, tag) do nothing;
	if found then return private.visit_page(page); end if;
	return (select visits from public.page_counts where item_id=page);
end
$$;

create function public.visit_page(page uuid, source_key text) returns bigint
language sql security invoker set search_path = '' as $$ select private.visit_once(page, source_key) $$;
-- Older Workers during rollout share one fallback slot per page.
create or replace function public.visit_page(page uuid) returns bigint
language sql security invoker set search_path = '' as $$ select private.visit_once(page, null) $$;
revoke all on function private.visit_once(uuid,text), public.visit_page(uuid,text) from public, anon, authenticated;
grant execute on function private.visit_once(uuid,text), public.visit_page(uuid,text) to anon, authenticated;
