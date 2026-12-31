-- Same list as RESERVED_SLUGS in app/lib/i18n/paths.ts: three pages changed their
-- address. The former ones stay reserved, since they still lead there.
create or replace function private.reserved_slugs() returns text[]
language sql immutable parallel safe set search_path = '' as $$
	select array[
		'demandes', 'requests', 'projets', 'projects', 'ressources', 'resources', 'standards',
		'personnes', 'people', 'c', 'ajouter', 'add', 'recherche', 'search', 'modifications', 'changes',
		'connexion', 'sign-in', 'a-propos', 'about', 'historique', 'history', 'modifier', 'edit',
		'manques', 'missing', 'gens', 'changements',
		'fr', 'en', 'actions', 'admin', 'api', 'assets', 'auth', 'demo', 'favicon.ico', 'index',
		'new', 'nouveau', 'robots.txt', 'sitemap.xml'
	]
$$;
