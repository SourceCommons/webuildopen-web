-- We Build Open: what the site calls. Every function here runs with the rights
-- of the person calling it, so the rules of the previous file always apply.

-- One row per item, with its texts, its communities and its counters. The
-- counters are always computed from the links.
create view public.item_cards with (security_invoker = true) as
select
	i.id, i.type, i.is_missing, i.url, i.license, i.created_by, i.created_at,
	(
		select coalesce(jsonb_agg(jsonb_build_object(
			'lang', t.lang, 'provenance', t.provenance, 'slug', t.slug, 'title', t.title,
			'summary', t.summary, 'body', t.body, 'already', t.already, 'todo', t.todo
		)), '[]'::jsonb)
		from public.item_texts t where t.item_id = i.id
	) as texts,
	array(
		select c.community_id from public.item_communities c where c.item_id = i.id order by c.community_id
	) as communities,
	(
		select count(distinct l.from_item) from public.links l join public.items p on p.id = l.from_item
		where l.to_item = i.id and l.verb = 'needs' and p.type = 'project'
	) as needed_by,
	(
		select count(distinct l.from_item) from public.links l join public.items p on p.id = l.from_item
		where l.to_item = i.id and l.verb = 'uses' and p.type = 'project'
	) as used_by
from public.items i;
grant select on public.item_cards to anon, authenticated;

-- Search ---------------------------------------------------------------------

create function public.search_items(query text, max_results integer default 50)
returns table (item_id uuid)
language sql stable security invoker set search_path = '' as $$
	select t.item_id
	from public.item_texts t
	where t.provenance <> 'pending' and (
		(t.lang = 'fr' and t.search @@ websearch_to_tsquery('private.french', query))
		or (t.lang = 'en' and t.search @@ websearch_to_tsquery('private.english', query))
		or (t.lang not in ('fr', 'en') and t.search @@ websearch_to_tsquery('private.plain', query))
		or private.fold(query) operator(extensions.<%) private.fold(t.title)
	)
	group by t.item_id
	order by max(
		ts_rank(t.search, websearch_to_tsquery(private.text_config(t.lang), query))
		+ extensions.word_similarity(private.fold(query), private.fold(t.title))
	) desc, t.item_id
	limit least(max_results, 200)
$$;

create function public.items_at(address text)
returns table (item_id uuid)
language sql stable security invoker set search_path = '' as $$
	select i.id from public.items i where private.url_key(i.url) = private.url_key(address)
	order by i.created_at limit 20
$$;

-- Items whose title or text shares a word with this title. A wide net: the site
-- then ranks them the same way as in the demo.
create function public.items_like(title text, max_results integer default 60)
returns table (item_id uuid)
language sql stable security invoker set search_path = '' as $$
	with wanted as (
		select
			nullif(replace(plainto_tsquery('private.french', title)::text, '&', '|'), '')::tsquery as french,
			nullif(replace(plainto_tsquery('private.english', title)::text, '&', '|'), '')::tsquery as english
	)
	select t.item_id
	from public.item_texts t, wanted
	where t.provenance <> 'pending' and (
		(t.lang = 'fr' and t.search @@ wanted.french)
		or (t.lang = 'en' and t.search @@ wanted.english)
		or private.fold(items_like.title) operator(extensions.<%) private.fold(t.title)
	)
	group by t.item_id
	order by max(extensions.word_similarity(private.fold(items_like.title), private.fold(t.title))) desc, t.item_id
	limit least(max_results, 200)
$$;

create function public.items_titled(titles text[])
returns table (item_id uuid)
language sql stable security invoker set search_path = '' as $$
	select distinct t.item_id from public.item_texts t
	where private.fold(t.title) = any (array(select private.fold(one) from unnest(titles[1:50]) as one))
$$;

-- Changes --------------------------------------------------------------------

create function private.require_account() returns uuid
language plpgsql stable set search_path = '' as $$
begin
	if auth.uid() is null then
		perform private.refuse('error.signed_out');
	end if;
	return auth.uid();
end
$$;

create function private.add_item(item jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	new_id uuid := gen_random_uuid();
begin
	insert into public.items (id, type, is_missing, url, license, created_by)
	values (
		new_id, item ->> 'type', (item ->> 'isMissing')::boolean, item ->> 'url', item ->> 'license', auth.uid()
	);
	insert into public.item_texts (item_id, lang, provenance, title, summary)
	values (new_id, item ->> 'lang', 'original', item ->> 'title', item ->> 'summary');
	insert into public.item_communities (item_id, community_id)
	select new_id, c.id from public.communities c where item -> 'communities' ? c.id;
	return new_id;
end
$$;

-- Publishes what the add page sends, all of it or nothing.
create function public.publish(submission jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	me uuid := private.require_account();
	item uuid := private.add_item(submission -> 'item');
	piece uuid;
	piece_is_missing boolean;
begin
	if (submission ->> 'maintain')::boolean then
		insert into public.links (from_item, verb, to_item, author)
		values (item, 'maintained_by', private.my_page(), me);
	end if;
	if submission -> 'need' ? 'create' then
		piece := private.add_item(submission -> 'need' -> 'create');
		insert into public.links (from_item, verb, to_item, author) values (item, 'needs', piece, me);
	elsif submission -> 'need' ? 'existing' then
		piece := (submission -> 'need' ->> 'existing')::uuid;
		select i.is_missing into piece_is_missing from public.items i where i.id = piece;
		insert into public.links (from_item, verb, to_item, author)
		values (item, case when piece_is_missing then 'needs' else 'uses' end, piece, me);
	end if;
	if submission ? 'forProject' then
		insert into public.links (from_item, verb, to_item, author)
		values ((submission ->> 'forProject')::uuid, 'needs', item, me);
	end if;
	return item;
end
$$;

-- Takes care of an item nobody looks after yet.
create function public.claim(item uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare
	me uuid := private.require_account();
begin
	perform pg_advisory_xact_lock(hashtextextended('claim/' || item::text, 0));
	if private.has_maintainer(item) then
		perform private.refuse('error.link.has_maintainer');
	end if;
	insert into public.links (from_item, verb, to_item, author)
	values (item, 'maintained_by', private.my_page(), me);
end
$$;

-- A missing piece gets its address. Whoever brings it looks after it, unless
-- someone already does.
create function public.mark_built(item uuid, url text, type text, license text) returns void
language plpgsql security invoker set search_path = '' as $$
begin
	perform private.require_account();
	if not exists (select 1 from public.items i where i.id = mark_built.item and i.is_missing) then
		perform private.refuse('error.built.already');
	end if;
	if not private.has_maintainer(item) then
		perform public.claim(item);
	end if;
	update public.items i
	set is_missing = false, url = mark_built.url, type = mark_built.type, license = mark_built.license
	where i.id = mark_built.item;
	if not found then
		perform private.refuse('error.built.not_yours');
	end if;
end
$$;

-- "needs" becomes "uses", only for the project whose maintainer says so.
create function public.confirm_use(project uuid, item uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare
	me uuid := private.require_account();
begin
	if not private.is_maintainer(project) then
		perform private.refuse('error.link.not_yours');
	end if;
	if exists (select 1 from public.items i where i.id = item and i.is_missing) then
		perform private.refuse('error.confirm.missing');
	end if;
	update public.links l set verb = 'uses', origin = 'confirmed', author = me
	where l.from_item = project and l.to_item = item and l.verb = 'needs';
	if not found then
		perform private.refuse('error.confirm.unknown');
	end if;
end
$$;

create function public.add_message(item uuid, lang text, body text) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	new_id uuid := gen_random_uuid();
begin
	insert into public.messages (id, item_id, author) values (new_id, item, private.require_account());
	insert into public.message_texts (message_id, lang, provenance, body)
	values (new_id, add_message.lang, 'original', add_message.body);
	return new_id;
end
$$;

revoke all on all functions in schema public from public, anon, authenticated;
revoke all on function private.require_account(), private.add_item(jsonb) from public;
grant execute on function
	public.search_items(text, integer), public.items_at(text), public.items_like(text, integer),
	public.items_titled(text[])
	to anon, authenticated;
grant execute on function
	private.require_account(), private.add_item(jsonb), public.publish(jsonb), public.claim(uuid),
	public.mark_built(uuid, text, text, text), public.confirm_use(uuid, uuid),
	public.add_message(uuid, text, text)
	to authenticated;
