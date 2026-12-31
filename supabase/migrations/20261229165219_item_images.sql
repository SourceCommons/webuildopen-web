-- One resized picture per page. Deleting the page deletes its bytes in the same transaction.
-- The private table is not exposed as an API collection. Only the requested version is served.
create table private.item_images (
	item_id uuid primary key references public.items (id) on delete cascade,
	version uuid not null default gen_random_uuid(),
	picture bytea not null check (
		octet_length(picture) between 20 and 524288
		and substr(picture, 1, 4) = 'RIFF'::bytea
		and substr(picture, 9, 4) = 'WEBP'::bytea
		and substr(picture, 13, 4) in ('VP8 '::bytea, 'VP8L'::bytea, 'VP8X'::bytea)
	)
);
alter table private.item_images enable row level security;
revoke all on private.item_images from public, anon, authenticated;
grant select on private.item_images to anon, authenticated;
grant insert (item_id, picture), update (picture, version), delete on private.item_images to authenticated;

-- The query on items is subject to the reader's own access rules, including when a page is hidden.
create policy "Only visible projects and resources have images" on private.item_images as restrictive
	for all to anon, authenticated using (
		exists (select from public.items i where i.id = item_id and not i.is_missing
			and i.type in ('project', 'code', 'data', 'api', 'model'))
	);
create policy "Readers see the image" on private.item_images for select to anon, authenticated using (true);
create policy "Editors change the image" on private.item_images for all to authenticated
	using (private.may_edit(item_id) or (select private.is_moderator()));

create function public.item_image_version(item uuid) returns uuid
language sql stable security invoker set search_path = '' as $$
	select i.version from private.item_images i where i.item_id = item
$$;

create function public.item_image(item uuid, requested uuid) returns text
language sql stable security invoker set search_path = '' as $$
	select encode(i.picture, 'base64') from private.item_images i where i.item_id = item and i.version = requested
$$;

-- A stale form cannot replace or remove a picture added in the meantime.
create function public.set_item_image(item uuid, previous uuid, picture text) returns void
language plpgsql security invoker set search_path = '' as $$
begin
	if not (private.may_edit(item) or private.is_moderator()) then
		perform private.refuse('error.edit.not_yours');
	end if;
	if picture is null then
		delete from private.item_images i where i.item_id = item and i.version = previous;
	elsif previous is null then
		insert into private.item_images (item_id, picture) values (item, decode(picture, 'base64'))
		on conflict (item_id) do nothing;
	else
		update private.item_images i set picture = decode(set_item_image.picture, 'base64'), version = gen_random_uuid()
		where i.item_id = item and i.version = previous;
	end if;
	if not found then perform private.refuse('error.image.changed'); end if;
exception when check_violation or invalid_parameter_value then
	perform private.refuse('error.photo');
end
$$;

create function public.publish_with_image(submission jsonb, picture text) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	page uuid := public.publish(submission);
begin
	perform public.set_item_image(page, null, picture);
	return page;
end
$$;

revoke all on function public.item_image_version(uuid), public.item_image(uuid, uuid),
	public.set_item_image(uuid, uuid, text), public.publish_with_image(jsonb, text) from public, anon, authenticated;
grant execute on function public.item_image_version(uuid), public.item_image(uuid, uuid) to anon, authenticated;
grant execute on function public.set_item_image(uuid, uuid, text), public.publish_with_image(jsonb, text) to authenticated;

-- Keep the author and time in the history (and the usual rate limit), never the old image.
alter table public.revisions drop constraint revisions_kind_check,
	add constraint revisions_kind_check check (kind in (
		'created', 'text_edited', 'image_edited', 'address_edited', 'linked', 'use_confirmed', 'built', 'message_added'
	));
create function private.record_image() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	insert into public.revisions (item_id, author, kind)
	select id, auth.uid(), 'image_edited' from public.items where id = coalesce(new.item_id, old.item_id);
	return null;
end
$$;
revoke all on function private.record_image() from public, anon, authenticated;
create trigger record_image after insert or update or delete on private.item_images
	for each row execute function private.record_image();
