-- We Build Open: a person completes their profile from one form: name, words about
-- themselves, address, and the picture shown next to what they write.

-- Only the public photo of a GitHub account, found when the account is created. The
-- photo of a Google account is private: it is never read.
alter table public.profiles
	add column photo text check (photo ~ '^https://avatars\.githubusercontent\.com/u/[0-9]{1,12}$'),
	-- One of the drawings of the site. Null means the photo, or a drawing picked for them.
	add column drawing smallint check (drawing between 0 and 9999);

create function private.github_photo(app jsonb, person jsonb) returns text
language sql immutable parallel safe set search_path = '' as $$
	select case when app ->> 'provider' = 'github'
		then substring(person ->> 'avatar_url' from '^https://avatars\.githubusercontent\.com/u/[0-9]{1,12}(?=[?]|$)')
	end
$$;
revoke all on function private.github_photo(jsonb, jsonb) from public;

update public.profiles p set photo = private.github_photo(u.raw_app_meta_data, u.raw_user_meta_data)
from auth.users u where u.id = p.id;

create function private.welcome_photo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	update public.profiles set photo = private.github_photo(new.raw_app_meta_data, new.raw_user_meta_data)
	where id = new.id;
	return null;
end
$$;
revoke all on function private.welcome_photo() from public;
-- Triggers run in the order of their names: this one comes after "welcome".
create trigger welcome_photo after insert on auth.users
	for each row execute function private.welcome_photo();

-- The same as before, except that the machine never translates the name of a person.
create or replace function private.prepare_text() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	name text := new.title;
	by_machine boolean := tg_op = 'UPDATE' and new.translated_at is distinct from old.translated_at;
begin
	if tg_op = 'UPDATE' then
		if new.item_id <> old.item_id or new.lang <> old.lang then
			perform private.refuse('error.item.unknown');
		end if;
		if auth.uid() is not null and not by_machine then
			new.provenance := case when old.provenance = 'original' then 'original' else 'reviewed' end;
		end if;
		new.slug := old.slug;
	end if;
	if by_machine and exists (
		select 1 from public.items i where i.id = new.item_id and i.type in ('person', 'organization')
	) then
		-- A name is the same in every language.
		select t.title into name from public.item_texts t
		where t.item_id = new.item_id and t.provenance = 'original';
		new.title := name;
	end if;
	if not by_machine then
		new.updated_by := coalesce(auth.uid(), new.updated_by);
	end if;
	new.updated_at := now();
	if new.lang not in ('fr', 'en') then
		new.slug := null;
		return new;
	end if;
	if new.provenance = 'pending' then
		select t.title into name from public.item_texts t
		where t.item_id = new.item_id and t.provenance = 'original';
	end if;
	if tg_op = 'INSERT' or new.title <> old.title then
		new.slug := private.free_slug(new.lang, name, new.item_id);
	end if;
	return new;
end
$$;

-- Puts a language back in line for the machine, and keeps its former address.
create function private.wait_for_translation(page uuid, waiting text) returns void
language plpgsql security definer set search_path = '' as $$
declare
	former public.item_texts;
begin
	delete from public.item_texts t where t.item_id = page and t.lang = waiting returning * into former;
	insert into public.item_texts (item_id, lang, provenance, updated_by)
	values (page, waiting, 'pending', auth.uid());
	insert into public.slug_redirects (lang, slug, item_id)
	select t.lang, former.slug, page from public.item_texts t
	where t.item_id = page and t.lang = waiting and t.slug <> former.slug
	on conflict on constraint slug_redirects_pkey do update set item_id = excluded.item_id;
end
$$;
revoke all on function private.wait_for_translation(uuid, text) from public;

create function private.save_profile(
	lang text, name text, summary text, body text, url text, drawing integer
) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
	page uuid := private.my_page();
	first public.item_texts;
	here public.item_texts;
	has_words boolean := save_profile.summary <> '' or save_profile.body <> '';
	new_words boolean;
begin
	perform 1 from public.items i where i.id = page and i.status = 'published' for update;
	if not found then
		perform private.refuse('error.edit.not_yours');
	end if;
	select * into first from public.item_texts t where t.item_id = page and t.provenance = 'original';
	select * into here from public.item_texts t where t.item_id = page and t.lang = save_profile.lang;
	if here.item_id is null then
		perform private.refuse('error.item.unknown');
	end if;
	-- While a translation is awaited, the form shows the original: sending it back as
	-- it was is not a translation.
	new_words := (save_profile.summary, save_profile.body) is distinct from (
		case when here.provenance = 'pending' then first.summary else here.summary end,
		case when here.provenance = 'pending' then first.body else here.body end
	);

	if first.lang <> here.lang and first.summary = '' and first.body = '' and has_words then
		-- An account starts with an empty text in English. The language of the first
		-- words becomes the original, so that the other one gets translated.
		delete from public.item_texts t where t.item_id = page;
		insert into public.item_texts (item_id, lang, provenance, title, summary, body, already, todo, updated_by)
		values (
			page, here.lang, 'original', save_profile.name, save_profile.summary, save_profile.body,
			here.already, here.todo, auth.uid()
		);
		insert into public.slug_redirects (lang, slug, item_id)
		select t.lang, former.slug, page
		from public.item_texts t
		join (values (first.lang::text, first.slug), (here.lang::text, here.slug)) as former (lang, slug)
			on former.lang = t.lang and former.slug <> t.slug
		where t.item_id = page
		on conflict on constraint slug_redirects_pkey do update set item_id = excluded.item_id;
		delete from public.slug_redirects r using public.item_texts t
		where t.item_id = page and r.lang = t.lang and r.slug = t.slug;
		insert into public.revisions (item_id, author, kind, lang, before, after)
		values (
			page, auth.uid(), 'text_edited', here.lang,
			jsonb_build_object('title', here.title, 'summary', here.summary, 'body', here.body),
			jsonb_build_object('title', save_profile.name, 'summary', save_profile.summary, 'body', save_profile.body)
		);
		if save_profile.name !~ '@' then
			update public.profiles p set display_name = save_profile.name where p.id = auth.uid();
		end if;
	else
		if new_words then
			update public.item_texts t
			set title = save_profile.name, summary = save_profile.summary, body = save_profile.body
			where t.item_id = page and t.lang = here.lang;
		end if;
		-- A name is the same in every language. The one that a machine wrote follows
		-- without being taken for the words of a person.
		update public.item_texts t set title = save_profile.name
		where t.item_id = page and t.title <> save_profile.name and t.provenance in ('original', 'reviewed');
		update public.item_texts t set title = save_profile.name, translated_at = o.updated_at
		from public.item_texts o
		where o.item_id = page and o.provenance = 'original' and (o.summary, o.body) = (first.summary, first.body)
			and t.item_id = page and t.provenance = 'automatic' and t.title <> save_profile.name
			and t.translated_at = first.updated_at;
		-- A language left empty since the account was created waits for its translation.
		if here.provenance = 'original' and has_words then
			perform private.wait_for_translation(page, t.lang) from public.item_texts t
			where t.item_id = page and t.provenance = 'reviewed' and t.summary = '' and t.body = '';
		end if;
	end if;

	update public.items i set url = save_profile.url::public.https_url
	where i.id = page and i.url is distinct from save_profile.url;
	update public.profiles p set drawing = save_profile.drawing where p.id = auth.uid();
end
$$;

create function public.save_profile(
	lang text, name text, summary text, body text, url text, drawing integer
) returns void
language sql security invoker set search_path = '' as $$
	select private.save_profile(lang, name, summary, body, url, drawing)
$$;
revoke all on function
	private.save_profile(text, text, text, text, text, integer),
	public.save_profile(text, text, text, text, text, integer)
	from public, anon, authenticated;
grant execute on function
	private.save_profile(text, text, text, text, text, integer),
	public.save_profile(text, text, text, text, text, integer)
	to authenticated;
