-- Keep the page and its dependent rows. The existing update policy restricts
-- changes to maintainers and moderators. Requests still use the resolution flow.
create or replace function private.guard_item() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if new.status <> old.status and auth.uid() is not null and not private.is_moderator() then
		perform private.refuse('error.edit.not_yours');
	end if;
	if new.is_missing and not old.is_missing then
		perform private.refuse('error.built.already');
	end if;
	if new.type <> old.type and new.is_missing = old.is_missing then
		if old.is_missing or old.type not in ('project','code','data','api','model')
			or new.type not in ('project','code','data','api','model') then
			perform private.refuse('error.type');
		end if;
		if new.type <> 'project' then
			if new.url is null then perform private.refuse('error.edit.resource_url'); end if;
			if exists (select 1 from public.links where from_item = old.id and verb = 'needs') then
				perform private.refuse('error.edit.needs');
			end if;
		end if;
		insert into public.revisions (item_id, author, kind) values (new.id, auth.uid(), 'type_edited');
	end if;
	if old.is_missing and not new.is_missing and new.url is null then
		perform private.refuse('error.url');
	end if;
	new.updated_at := now();
	return new;
end
$$;

alter table public.revisions drop constraint revisions_kind_check,
	add constraint revisions_kind_check check (kind in (
		'created', 'text_edited', 'image_edited', 'address_edited', 'linked', 'use_confirmed', 'built', 'message_added',
		'use_declared', 'review_added', 'type_edited'
	));
