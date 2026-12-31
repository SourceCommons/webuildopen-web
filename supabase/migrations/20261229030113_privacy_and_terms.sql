-- We Build Open: no page may take the address of the privacy page or of the terms.

-- Same list as RESERVED_SLUGS in app/lib/i18n/paths.ts.
create or replace function private.reserved_slugs() returns text[]
language sql immutable parallel safe set search_path = '' as $$
	select array[
		'demandes', 'requests', 'projets', 'projects', 'ressources', 'resources', 'standards',
		'personnes', 'people', 'espaces', 'spaces', 'ajouter', 'add', 'recherche', 'search',
		'modifications', 'changes', 'nouveautes', 'news', 'connexion', 'sign-in', 'a-propos', 'about',
		'confidentialite', 'privacy', 'conditions', 'terms',
		'historique', 'history', 'modifier', 'edit', 'manques', 'missing', 'gens', 'changements',
		'fr', 'en', 'actions', 'admin', 'api', 'assets', 'auth', 'demo', 'drawings', 'photos',
		'favicon.ico', 'index', 'new', 'nouveau', 'robots.txt', 'sitemap.xml'
	]
$$;
