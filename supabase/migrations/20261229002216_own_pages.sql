-- We Build Open: a page belongs to the people who look after it.
-- Before, any signed-in person could rewrite any text. Now a page with someone in
-- charge is theirs, a page about a person is that person's, and only the pages
-- nobody looks after stay open to everyone.

-- The same question as mayEdit() in app/lib/domain/edits.ts.
create function private.may_edit(item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select auth.uid() is not null and exists (
		select 1 from public.items i where i.id = may_edit.item and case
			when i.type in ('person', 'organization') then i.created_by = auth.uid()
			else private.is_maintainer(i.id) or not private.has_maintainer(i.id)
		end
	)
$$;
revoke all on function private.may_edit(uuid) from public;
grant execute on function private.may_edit(uuid) to anon, authenticated;

drop policy "Any signed-in person improves a text" on public.item_texts;
create policy "People edit their own pages, and the ones nobody looks after" on public.item_texts
	for update to authenticated
	using (
		exists (select 1 from public.items i where i.id = item_id)
		and (private.may_edit(item_id) or (select private.is_moderator()))
	)
	with check (updated_by = (select auth.uid()));

-- What a page is based on, respects or belongs to is said from that page.
drop policy "Signed-in people link under their own name" on public.links;
create policy "People link their own pages, under their own name" on public.links for insert to authenticated
	with check (
		author = (select auth.uid()) and origin = 'declared'
		and case
			when verb in ('uses', 'needs') then private.is_maintainer(from_item)
			when verb = 'maintained_by' then private.is_maintainer(from_item)
				-- A standard is shared: nobody may keep it for themselves.
				or (
					not private.has_maintainer(from_item) and to_item = (select private.my_page())
					and exists (select 1 from public.items i where i.id = from_item and i.type <> 'standard')
				)
			else private.may_edit(from_item)
		end
	);

-- A translation leaves no line in the history, so on an open page only its creator
-- and the last person who rewrote it may bring one.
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
	select 'message', m.id, site.lang, o.lang::text, m.created_at, jsonb_build_object('text', o.body)
	from public.messages m
	join public.message_texts o on o.message_id = m.id and o.provenance = 'original'
	cross join unnest(array['fr', 'en']) as site (lang)
	where m.author = me and m.status = 'published' and site.lang <> o.lang
		and not exists (select 1 from public.message_texts x where x.message_id = m.id and x.lang = site.lang)
	order by 5 desc
$$;
