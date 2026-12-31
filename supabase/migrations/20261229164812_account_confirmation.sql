-- Deletion has no target parameter. A signed-out session cannot delete its former account.
create function private.account_to_delete() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
	me uuid := private.require_account();
	session_id uuid := (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id')::uuid;
begin
	if not exists (select from auth.sessions s where s.user_id = me and s.id = session_id) then
		perform private.refuse('error.signed_out');
	end if;
	return me;
end
$$;

-- Storage owns the bytes. First let the site remove every upload, including older photos.
create function public.my_avatar_files() returns text[]
language sql stable security invoker set search_path = '' as $$
	select array(select o.name from storage.objects o where o.bucket_id = 'avatars'
		and o.name like (select private.account_to_delete()) || '/%')
$$;

create function private.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
	me uuid := private.account_to_delete();
begin
	if exists (select from storage.objects where bucket_id = 'avatars' and name like me || '/%') then
		perform private.refuse('error.account.delete');
	end if;
	-- The existing farewell trigger removes the person's page. Other posts lose their author.
	delete from auth.users where id = me;
	if not found then perform private.refuse('error.signed_out'); end if;
end
$$;

create function public.delete_account() returns void
language sql security invoker set search_path = '' as $$
	select private.delete_account()
$$;

revoke all on function private.account_to_delete(), public.my_avatar_files(), private.delete_account(),
	public.delete_account() from public, anon, authenticated;
grant execute on function private.account_to_delete(), public.my_avatar_files(), private.delete_account(),
	public.delete_account() to authenticated;
