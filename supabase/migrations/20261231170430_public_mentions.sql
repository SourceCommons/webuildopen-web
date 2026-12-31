-- One shared handle in both languages. The French address is unique, including
-- former addresses, even when two pages have the same title.
create function public.mention_suggestions(query text)
returns table(item_id uuid) language sql stable security invoker set search_path = '' as $$
	with needle as (select private.fold(left(trim(query), 100)) as q)
	select t.item_id
	from public.item_texts t join public.items i on i.id = t.item_id cross join needle
	where i.status = 'published' and t.provenance <> 'pending'
		and strpos(private.fold(t.title), q) > 0
	group by t.item_id, i.created_at
	order by min(case when private.fold(t.title) = q then 0
		when starts_with(private.fold(t.title), q) then 1 else 2 end), i.created_at desc, t.item_id
	limit 8
$$;

create function public.mentioned_pages(handles text[])
returns table(handle text, item_id uuid) language sql stable security invoker set search_path = '' as $$
	select a.slug, a.item_id from (
		select t.slug, t.item_id from public.item_texts t where t.lang = 'fr' and t.slug = any(handles)
		union all
		select r.slug, r.item_id from public.slug_redirects r where r.lang = 'fr' and r.slug = any(handles)
	) a join public.items i on i.id = a.item_id where i.status = 'published'
$$;

-- Match whole handles only. Ignore mail addresses, paths and code samples.
create function private.mention_handles(body text) returns text[]
language sql immutable strict parallel safe set search_path = '' as $$
	select array(
		select distinct private.fold(m[1]) from regexp_matches(
			regexp_replace(body, '`[^`]*`', ' ', 'g'),
			'(?<![[:alnum:]_/@.-])@([[:alnum:]]+(-[[:alnum:]]+)*)(?![[:alnum:]_@-])', 'g'
		) as m
	)
$$;
revoke all on function private.mention_handles(text) from public;
grant execute on function private.mention_handles(text) to anon, authenticated;

create index item_mentions on public.item_texts using gin
	(private.mention_handles(title || ' ' || summary || ' ' || body || ' ' || already || ' ' || todo));
create index message_mentions on public.message_texts using gin (private.mention_handles(body));

-- Read the current published texts, so edits, moderation and deletions take
-- effect immediately. One result per page and one per discussion.
create function public.mentions_of(target uuid)
returns table(item_id uuid, message_id uuid) language sql stable security invoker set search_path = '' as $$
	with names as (
		select array(
			select slug from public.item_texts where item_id = target and lang = 'fr'
			union all
			select slug from public.slug_redirects where item_id = target and lang = 'fr'
		) as handles from public.items where id = target and status = 'published'
	), sources as (
		select t.item_id, null::uuid as message_id, max(t.updated_at) as stamp
		from public.item_texts t join public.items i on i.id = t.item_id cross join names
		where t.item_id <> target and i.status = 'published' and t.provenance in ('original','reviewed')
			and private.mention_handles(t.title || ' ' || t.summary || ' ' || t.body || ' ' || t.already || ' ' || t.todo) && names.handles
		group by t.item_id
		union all
		(select distinct on (m.item_id) m.item_id, m.id, m.created_at
		from public.message_texts t join public.messages m on m.id = t.message_id
			join public.items i on i.id = m.item_id cross join names
		where i.status = 'published' and m.status = 'published' and t.provenance = 'original'
			and private.mention_handles(t.body) && names.handles
		order by m.item_id, m.created_at desc, m.id)
	)
	select s.item_id, s.message_id from sources s order by s.stamp desc, s.item_id
$$;

revoke all on function public.mention_suggestions(text), public.mentioned_pages(text[]), public.mentions_of(uuid) from public;
grant execute on function public.mention_suggestions(text), public.mentioned_pages(text[]), public.mentions_of(uuid) to anon, authenticated;
