-- We Build Open: an account without a public name gets the name and the drawing of an
-- animal, such as "BlueLupus", instead of "Person 991d". No two accounts get the same one.

-- Same lists, in the same order, as app/content/animals.json and COLOURS in
-- app/lib/domain/drawings.ts. A test compares them. A new animal goes last.
create function private.drawing_name(number integer) returns text
language sql immutable parallel safe set search_path = '' as $$
	select (array[
		'Blue', 'Coral', 'Green', 'Violet', 'Amber', 'Teal', 'Pink', 'Olive', 'Navy', 'Orange', 'Mint', 'Plum',
		'Sky', 'Red', 'Lemon', 'Lilac', 'Copper', 'Lime', 'Ruby', 'Sand'
	])[number % 20 + 1] || (array[
		'Lupus', 'Vulpes', 'Ursus', 'Leo', 'Tigris', 'Lynx', 'Panthera', 'Acinonyx', 'Felis', 'Canis', 'Equus',
		'Zebra', 'Taurus', 'Bison', 'Bubalus', 'Capra', 'Ibex', 'Aries', 'Cervus', 'Alces', 'Rangifer', 'Dama',
		'Gazella', 'Oryx', 'Camelus', 'Lama', 'Giraffa', 'Okapia', 'Elephas', 'Rhinoceros', 'Hippopotamus',
		'Tapirus', 'Lepus', 'Sciurus', 'Castor', 'Erinaceus', 'Vespertilio', 'Lutra', 'Meles', 'Mustela', 'Gulo',
		'Marmota', 'Macropus', 'Suricata', 'Ailurus', 'Bradypus', 'Procyon', 'Delphinus', 'Balaena', 'Orca',
		'Aquila', 'Falco', 'Milvus', 'Bubo', 'Corvus', 'Pica', 'Columba', 'Turtur', 'Passer', 'Hirundo', 'Upupa',
		'Alcedo', 'Sturnus', 'Buceros', 'Psittacus', 'Ara', 'Tucana', 'Colibri', 'Gallus', 'Phasianus', 'Anser',
		'Cygnus', 'Ciconia', 'Grus', 'Ardea', 'Ibis', 'Phoenicopterus', 'Pelecanus', 'Larus', 'Struthio',
		'Casuarius', 'Apteryx', 'Spheniscus', 'Fratercula', 'Diomedea', 'Testudo', 'Chelonia', 'Crocodilus',
		'Iguana', 'Chamaeleon', 'Gekko', 'Varanus', 'Vipera', 'Salamandra', 'Rana', 'Hyla', 'Squalus', 'Raia',
		'Salmo', 'Carpio', 'Thunnus', 'Hippocampus', 'Octopus', 'Asterias', 'Pecten', 'Cochlea', 'Homarus',
		'Scorpio', 'Aranea', 'Apis', 'Bombus', 'Vespa', 'Formica', 'Papilio', 'Libellula', 'Cicada', 'Locusta',
		'Scarabaeus', 'Lucanus', 'Mantis'
	])[number / 20 + 1]
$$;

-- "Blue Lupus" and "bluelupus" look the same.
create function private.bare_name(name text) returns text
language sql immutable parallel safe set search_path = '' as $$
	select replace(private.slugify(name), '-', '')
$$;

-- The drawing given with the account. "drawing" stays the one that the person picked.
alter table public.profiles add column own_drawing smallint check (own_drawing between 0 and 2399);

-- One account at a time takes a name, or two could take the same.
create function private.lock_names() returns void
language sql volatile set search_path = '' as $$
	select pg_advisory_xact_lock(hashtextextended('drawing names', 0))
$$;

-- Never a name that someone or some page has, or had: its address still leads there.
create function private.is_name_free(name text) returns boolean
language sql stable security definer set search_path = '' as $$
	select not exists (select 1 from public.profiles p where private.bare_name(p.display_name) = lower(name))
		and not exists (select 1 from public.item_texts t where t.slug = lower(name))
		and not exists (select 1 from public.slug_redirects r where r.slug = lower(name))
$$;

-- A drawing at random, whose name is free. One that nobody has comes first.
create function private.free_drawing() returns smallint
language plpgsql volatile security definer set search_path = '' as $$
declare
	free smallint;
begin
	perform private.lock_names();
	with taken as (
		select private.bare_name(p.display_name) as name from public.profiles p
		union select t.slug from public.item_texts t where t.slug is not null
		union select r.slug from public.slug_redirects r
	)
	select n into free from generate_series(0, 2399) as n
	where lower(private.drawing_name(n)) not in (select name from taken)
	order by exists (select 1 from public.profiles p where p.own_drawing = n or p.drawing % 2400 = n), random() limit 1;
	return coalesce(free, floor(random() * (2399 + 1))::smallint);
end
$$;

-- The name of a drawing. Once every name is taken, a number follows: "BlueLupus2".
create function private.free_drawing_name(number integer) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
	name text := private.drawing_name(number);
	suffix integer := 1;
begin
	perform private.lock_names();
	while not private.is_name_free(name) loop
		suffix := suffix + 1;
		name := private.drawing_name(number) || suffix;
	end loop;
	return name;
end
$$;

-- Whether another account still goes by this name, given by the site. Names that people
-- choose may be alike: two people can be called Marie Tremblay.
create function private.is_given_to_another(name text, person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (
		select 1 from public.profiles p
		where p.id <> person and private.bare_name(p.display_name) = private.bare_name(name)
			and rtrim(private.bare_name(p.display_name), '0123456789') = lower(private.drawing_name(p.own_drawing))
	)
$$;

create function private.guard_name() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if new.display_name is distinct from old.display_name then
		perform private.lock_names();
		if private.is_given_to_another(new.display_name, new.id) then
			perform private.refuse('error.name.given');
		end if;
	end if;
	return new;
end
$$;

-- The accounts that exist: a drawing for each, and a name for those that had a number.
do $$
declare
	person record;
	page record;
	given smallint;
	new_name text;
	last_revision bigint;
begin
	select coalesce(max(r.id), 0) into last_revision from public.revisions r;
	for person in select p.id, p.item_id, p.display_name, p.drawing % 2400 as chosen from public.profiles p order by p.created_at, p.id loop
		-- Keep the animal already selected on the site, including mapped geometric patterns.
		given := case when person.chosen is not null and private.is_name_free(private.drawing_name(person.chosen))
			and not exists (select from public.profiles p where p.own_drawing = person.chosen)
			then person.chosen else private.free_drawing() end;
		update public.profiles p set own_drawing = given, drawing = person.chosen
		where p.id = person.id;
		continue when person.display_name <> 'Person ' || left(person.id::text, 4);
		new_name := private.free_drawing_name(given);
		update public.profiles p set display_name = new_name where p.id = person.id;
		-- Their page follows, in every language. Its former address still leads to it.
		select t.updated_at, t.lang into page from public.item_texts t
		where t.item_id = person.item_id and t.provenance = 'original';
		update public.item_texts t set title = new_name
		where t.item_id = person.item_id and t.provenance in ('original', 'reviewed');
		update public.item_texts t set title = new_name, translated_at = o.updated_at
		from public.item_texts o
		where o.item_id = person.item_id and o.provenance = 'original'
			and t.item_id = person.item_id and t.provenance = 'automatic' and t.translated_at = page.updated_at;
		perform private.wait_for_translation(person.item_id, t.lang) from public.item_texts t
		where t.item_id = person.item_id and t.lang in ('fr', 'en')
			and (t.provenance = 'pending' or (t.provenance = 'automatic' and t.title <> new_name));
		-- Only the automatic rename of this page is absent from its history.
		delete from public.revisions r where r.item_id = person.item_id and r.id > last_revision
			and r.author is null and r.kind = 'text_edited';
	end loop;
end
$$;

alter table public.profiles alter column own_drawing set not null;
alter table public.profiles
	drop constraint profiles_drawing_check,
	add constraint profiles_drawing_check check (drawing between 0 and 2399);
grant select (own_drawing) on public.profiles to anon, authenticated;
create trigger guard_name before update of display_name on public.profiles
	for each row execute function private.guard_name();

-- Check the pair again under the same lock used for sign-ups, even for simultaneous saves.
create function private.guard_drawing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	perform private.lock_names();
	if exists (select from public.profiles p where p.id <> new.id and new.drawing in (p.own_drawing, p.drawing)) then
		perform private.refuse('error.drawing.taken');
	end if;
	return new;
end
$$;
revoke all on function private.guard_drawing() from public, anon, authenticated;
create trigger guard_drawing before update of drawing on public.profiles
	for each row when (new.drawing is not null and new.drawing is distinct from old.drawing
		and (old.drawing is not null or old.photo is not null or new.drawing <> old.own_drawing))
	execute function private.guard_drawing();

-- A single aggregate, independent of the API row limit. The two columns are public.
create function public.taken_drawings() returns smallint[]
language sql stable security invoker set search_path = '' as $$
	select array(select distinct d from public.profiles p, lateral unnest(array[p.drawing, p.own_drawing]) d
		where p.id <> (select auth.uid()) and d is not null)
$$;
revoke all on function public.taken_drawings() from public, anon, authenticated;
grant execute on function public.taken_drawings() to authenticated;

-- The same as before, except for the drawing and the name that comes with it.
create or replace function private.welcome() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	given constant smallint := private.free_drawing();
	name text := '';
	page uuid := gen_random_uuid();
begin
	if new.raw_app_meta_data ->> 'provider' in ('github', 'x') then
		name := left(btrim(coalesce(new.raw_user_meta_data ->> 'user_name', '')), 80);
	end if;
	if name ~ '@' or private.slugify(name) = '' or private.is_given_to_another(name, new.id) then
		name := private.free_drawing_name(given);
	end if;
	insert into public.profiles (id, display_name, own_drawing) values (new.id, name, given);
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

revoke all on function
	private.drawing_name(integer), private.bare_name(text), private.lock_names(), private.is_name_free(text),
	private.free_drawing(), private.free_drawing_name(integer), private.is_given_to_another(text, uuid),
	private.guard_name()
	from public, anon, authenticated;
