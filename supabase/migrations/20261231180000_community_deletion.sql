-- Count every linked page, including hidden ones and pages whose author left.
create function private.can_delete_space(space text) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (
		select from public.communities c where c.id = space and (
			exists (select from public.superadmins where profile_id = private.active_profile())
			or (c.created_by = private.active_profile() and not exists (
				select from public.item_communities u join public.items i on i.id = u.item_id
				where u.community_id = c.id and i.created_by is distinct from c.created_by
			))
		)
	)
$$;
revoke all on function private.can_delete_space(text) from public;
grant execute on function private.can_delete_space(text) to anon, authenticated;

-- Empty communities remain accessible to people who can remove them.
create or replace view public.space_cards with (security_invoker = true) as
select
	c.id, used.uses,
	(
		select coalesce(jsonb_agg(jsonb_build_object('lang', t.lang, 'slug', t.slug, 'name', t.name, 'summary', t.summary)), '[]'::jsonb)
		from public.community_texts t where t.community_id = c.id
	) as texts,
	(select count(*) from public.community_members m where m.community_id = c.id) as members,
	private.can_delete_space(c.id) as can_delete
from public.communities c
cross join lateral (
	select count(*) as uses from public.item_communities u
	join public.items i on i.id = u.item_id where u.community_id = c.id
) used
where used.uses > 0 or private.can_delete_space(c.id);

create function private.delete_space(space text) returns void
language plpgsql security definer set search_path = '' as $$
begin
	-- Lock before rechecking. New links need a key-share lock on this row.
	perform 1 from public.communities where id = space for update;
	if not found or not private.can_delete_space(space) then
		perform private.refuse('error.space.delete');
	end if;
	-- Only names, memberships and the links to pages cascade.
	delete from public.communities where id = space;
end
$$;

create function public.delete_space(space text) returns void
language sql security invoker set search_path = '' as $$
	select private.delete_space(space)
$$;
revoke all on function private.delete_space(text), public.delete_space(text) from public, anon, authenticated;
grant execute on function private.delete_space(text), public.delete_space(text) to authenticated;

-- Published projects stay online. Only the superadmin inbox needs this list.
create view public.unassigned_projects with (security_invoker = true) as
select i.id, i.created_at from public.items i
where i.type = 'project' and i.status = 'published'
	and exists (select profile_id from public.superadmins where profile_id = private.active_profile())
	and not exists (select from public.item_communities u where u.item_id = i.id);
revoke all on public.unassigned_projects from public, anon, authenticated;
grant select on public.unassigned_projects to authenticated;

-- Share the name checks and creation logic between editing and the inbox.
create function private.write_spaces(item uuid, names text[], lang text) returns void
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
declare
	typed text;
	key text;
	space text;
	wanted text[] := '{}';
begin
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
			insert into public.communities (id, lang, created_by) values (key, write_spaces.lang, auth.uid());
			insert into public.community_texts (community_id, lang, slug, name, is_pending)
			select key, site.lang, key, typed, site.lang <> write_spaces.lang from unnest(array['fr', 'en']) as site (lang);
			space := key;
		end if;
		wanted := wanted || space;
	end loop;
	delete from public.item_communities u where u.item_id = write_spaces.item and u.community_id <> all (wanted);
	insert into public.item_communities (item_id, community_id)
	select write_spaces.item, one from unnest(wanted) as one on conflict do nothing;
end
$$;
revoke all on function private.write_spaces(uuid, text[], text) from public, anon, authenticated;

create or replace function private.set_spaces(item uuid, names text[], lang text) returns void
language plpgsql security definer set search_path = '' as $$
begin
	if auth.uid() is null or not (
		private.is_maintainer(item) or private.is_moderator()
		or (private.wrote_item(item) and not private.has_maintainer(item))
	) then
		perform private.refuse('error.edit.not_yours');
	end if;
	perform 1 from public.items where id = item for update;
	perform private.write_spaces(item, names, lang);
end
$$;

create function private.assign_project(item uuid, names text[], lang text) returns void
language plpgsql security definer set search_path = '' as $$
begin
	if not exists (select from public.superadmins where profile_id = private.active_profile()) then
		perform private.refuse('error.edit.not_yours');
	end if;
	if coalesce(cardinality(names), 0) = 0 then
		perform private.refuse('error.spaces.required');
	end if;
	-- Never overwrite choices made while the inbox was open.
	perform 1 from public.items where id = item and type = 'project' and status = 'published' for update;
	if not found or exists (select from public.item_communities where item_id = item) then
		perform private.refuse('error.project.assigned');
	end if;
	perform private.write_spaces(item, names, lang);
end
$$;

create function public.assign_project(item uuid, names text[], lang text) returns void
language sql security invoker set search_path = '' as $$
	select private.assign_project(item, names, lang)
$$;
revoke all on function private.assign_project(uuid, text[], text), public.assign_project(uuid, text[], text)
	from public, anon, authenticated;
grant execute on function private.assign_project(uuid, text[], text), public.assign_project(uuid, text[], text)
	to authenticated;
