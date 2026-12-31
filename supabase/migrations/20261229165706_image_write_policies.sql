-- Leave SELECT to the existing reader policy. The restrictive page visibility
-- rule still applies to every operation, including the three writes below.
drop policy "Editors change the image" on private.item_images;
create policy "Editors add an image" on private.item_images for insert to authenticated
	with check (private.may_edit(item_id) or (select private.is_moderator()));
create policy "Editors replace an image" on private.item_images for update to authenticated
	using (private.may_edit(item_id) or (select private.is_moderator()));
create policy "Editors remove an image" on private.item_images for delete to authenticated
	using (private.may_edit(item_id) or (select private.is_moderator()));
