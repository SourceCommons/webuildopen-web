-- Direct messages never join a public discussion, a revision or a search result.
create table public.direct_messages (
	id uuid primary key default gen_random_uuid(),
	sender uuid not null default auth.uid() references public.profiles(id) on delete cascade,
	recipient uuid not null references public.profiles(id) on delete cascade,
	lang public.writing_lang not null,
	body text not null check (char_length(body) between 1 and 2000 and btrim(body) <> ''),
	created_at timestamptz not null default now(),
	edited_at timestamptz,
	translations jsonb not null default '{}',
	check (sender <> recipient)
);
create index direct_sent on public.direct_messages(sender, created_at desc);
create index direct_received on public.direct_messages(recipient, created_at desc);
alter table public.direct_messages enable row level security;
revoke all on public.direct_messages from public, anon, authenticated;
grant select, delete, insert(recipient, lang, body), update(body, lang) on public.direct_messages to authenticated;
create policy participants on public.direct_messages for select to authenticated
	using ((select auth.uid()) in (sender, recipient));
create policy send on public.direct_messages for insert to authenticated with check (
	sender = (select auth.uid()) and exists (
		select 1 from public.profiles p join public.items i on i.id = p.item_id
		where p.id = recipient and i.status = 'published'
	)
);
create policy edit_own on public.direct_messages for update to authenticated
	using (sender = (select auth.uid())) with check (sender = (select auth.uid()));
create policy remove_own on public.direct_messages for delete to authenticated
	using (sender = (select auth.uid()));
create trigger slow_down before insert on public.direct_messages
	for each row execute function private.slow_down('sender', '10');

-- No new public posts on profiles. Earlier contributions remain publicly readable.
create policy no_public_profile_replies on public.messages as restrictive for insert to authenticated
	with check (exists (select 1 from public.items i where i.id = item_id and i.type not in ('person', 'organization')));

-- Changing an original invalidates its previous translations, including jobs in flight.
alter table public.message_texts add column edited_at timestamptz;
grant update(body) on public.message_texts to authenticated;
create policy edit_own_original on public.message_texts for update to authenticated
	using (provenance = 'original' and private.wrote_message(message_id))
	with check (provenance = 'original' and private.wrote_message(message_id) and btrim(body) <> '');

create function private.revise_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	new.edited_at := clock_timestamp();
	if tg_table_name = 'direct_messages' then
		new.translations := '{}';
	else
		delete from public.message_texts t where t.message_id = old.message_id and t.provenance <> 'original';
	end if;
	return new;
end
$$;
revoke all on function private.revise_message() from public, anon, authenticated;
create trigger revise before update of body, lang on public.direct_messages
	for each row execute function private.revise_message();
create trigger revise before update of body on public.message_texts
	for each row execute function private.revise_message();

-- Keep the inbox small. RLS applies to the caller of this function.
create function public.my_conversations()
returns table (partner uuid, last_at timestamptz)
language sql stable security invoker set search_path = '' as $$
	select case when sender = auth.uid() then recipient else sender end, max(created_at)
	from public.direct_messages
	group by 1 order by 2 desc
$$;
revoke all on function public.my_conversations() from public, anon, authenticated;
grant execute on function public.my_conversations() to authenticated;


create or replace function private.waiting_translations(me uuid)
returns table (kind text, target uuid, lang text, source_lang text, source_at timestamptz, fields jsonb)
language sql stable security definer set search_path = '' as $$
	select 'item', i.id, t.lang::text, o.lang::text, o.updated_at, jsonb_build_object(
		'title', o.title, 'summary', o.summary, 'body', o.body, 'already', o.already, 'todo', o.todo
	)
	from public.items i
	join public.item_texts o on o.item_id = i.id and o.provenance = 'original' and o.title <> ''
	join public.item_texts t on t.item_id = i.id and t.lang in ('fr', 'en') and t.lang <> o.lang
	where i.status = 'published'
		and (t.provenance = 'pending' or (t.provenance = 'automatic' and t.translated_at is distinct from o.updated_at))
		and private.may_edit(i.id)
		and (i.created_by = me or o.updated_by = me or private.is_maintainer(i.id))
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

create or replace function private.save_translation(
	kind text, target uuid, lang text, source_at timestamptz, fields jsonb
) returns boolean
language plpgsql security definer set search_path = '' as $$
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
		if coalesce(char_length(fields ->> 'text'), 0) not between 1 and 2000 then return false; end if;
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
