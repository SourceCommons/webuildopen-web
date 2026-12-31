-- We Build Open: corrections to the file before, as they were installed. Only functions change.

-- The name of an account on X is public, like the one on GitHub: it names the page of
-- the person, who can change it. Nothing else changes in this function.
create or replace function private.welcome() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	neutral constant text := 'Person ' || left(new.id::text, 4);
	name text := neutral;
	page uuid := gen_random_uuid();
begin
	if new.raw_app_meta_data ->> 'provider' in ('github', 'x') then
		name := left(btrim(coalesce(new.raw_user_meta_data ->> 'user_name', '')), 80);
	end if;
	if name ~ '@' or private.slugify(name) = '' then
		name := neutral;
	end if;
	insert into public.profiles (id, display_name) values (new.id, name);
	insert into public.items (id, type, created_by) values (page, 'person', new.id);
	insert into public.item_texts (item_id, lang, provenance, title, updated_by)
	values (page, 'en', 'original', name, new.id);
	-- A name is the same in every language.
	update public.item_texts set title = name, provenance = 'reviewed' where item_id = page and lang = 'fr';
	delete from public.revisions where item_id = page and kind = 'text_edited';
	update public.profiles set item_id = page where id = new.id;
	return null;
end
$$;

-- Moderators may choose the spaces of a page, and a name with a comma is refused.
create or replace function private.set_spaces(item uuid, names text[], lang text) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
	typed text;
	key text;
	space text;
	wanted text[] := '{}';
begin
	-- Whoever added a page chooses, until someone looks after it.
	if auth.uid() is null or not (
		private.is_maintainer(set_spaces.item) or private.is_moderator()
		or (private.wrote_item(set_spaces.item) and not private.has_maintainer(set_spaces.item))
	) then
		perform private.refuse('error.edit.not_yours');
	end if;
	if names is null or array_position(names, null) is not null then
		perform private.refuse('error.spaces.name');
	end if;
	if cardinality(names) > 5 then
		perform private.refuse('error.spaces.many');
	end if;
	-- Two people may bring the same spaces at the same moment: always locked in the same order.
	perform pg_advisory_xact_lock(hashtextextended('space/' || one.key, 0))
	from (select distinct private.slugify(n) as key from unnest(names) as n order by 1) as one;
	foreach typed in array names loop
		typed := btrim(regexp_replace(typed, '\s+', ' ', 'g'));
		key := private.slugify(typed);
		if key = '' or typed ~ '[,;]' or char_length(typed) > 40 or char_length(key) > 40
			or key = any (private.reserved_spaces()) then
			perform private.refuse('error.spaces.name');
		end if;
		select t.community_id into space from public.community_texts t
		where key in (t.slug, t.community_id, private.slugify(t.name))
		order by t.community_id = key desc, t.community_id limit 1;
		if space is null then
			insert into public.communities (id, lang, created_by) values (key, set_spaces.lang, auth.uid());
			insert into public.community_texts (community_id, lang, slug, name, is_pending)
			select key, site.lang, key, typed, site.lang <> set_spaces.lang from unnest(array['fr', 'en']) as site (lang);
			space := key;
		end if;
		wanted := wanted || space;
	end loop;
	delete from public.item_communities u where u.item_id = set_spaces.item and u.community_id <> all (wanted);
	insert into public.item_communities (item_id, community_id)
	select set_spaces.item, one from unnest(wanted) as one on conflict do nothing;
end
$$;

create or replace function private.add_item(item jsonb) returns uuid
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
	-- "communities" is what the site sent before this file.
	if jsonb_array_length(coalesce(item -> 'spaces', item -> 'communities', '[]')) > 0 then
		perform private.set_spaces(
			new_id, array(select jsonb_array_elements_text(coalesce(item -> 'spaces', item -> 'communities'))),
			item ->> 'lang'
		);
	end if;
	return new_id;
end
$$;

create or replace function private.save_translation(
	kind text, target uuid, lang text, source_at timestamptz, fields jsonb
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
	run bigint;
	named text := btrim(left(btrim(fields ->> 'name'), 40));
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
	else
		insert into public.message_texts (message_id, lang, provenance, body)
		values (save_translation.target, save_translation.lang, 'automatic', fields ->> 'text')
		on conflict do nothing;
	end if;
	update private.translation_runs set done_at = clock_timestamp(), result = fields where id = run;
	return true;
end
$$;
