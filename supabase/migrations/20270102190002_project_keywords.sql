-- Reuse the existing tag details for community keywords. Keep legacy Wikidata identifiers valid.
create or replace function private.valid_tags(ids text[], details jsonb) returns boolean
language sql immutable strict set search_path = '' as $$
	select cardinality(ids) <= 5 and coalesce(array_ndims(ids), 1) = 1
		and cardinality(ids) = (select count(distinct id) from unnest(ids) id)
		and jsonb_array_length(details) <= 5 and octet_length(details::text) <= 16384
		and not exists (
			select from jsonb_array_elements(details) d
			where not coalesce((d->>'id') = any(ids) and (
				d->>'id' ~ '^Q[1-9][0-9]{0,11}$' or (
					d->>'id' = 'k:' || (d->>'name') and d->>'name' = d->>'fr'
					and length(d->>'name') between 1 and 20
					and d->>'name' = lower(btrim(normalize(d->>'name', NFC)))
					and d->>'name' !~ '[[:cntrl:],/<>|]|  '
				)
			)
				and jsonb_typeof(d->'name') = 'string' and length(d->>'name') between 1 and 120
				and jsonb_typeof(d->'fr') = 'string' and length(d->>'fr') <= 120
				and jsonb_array_length(coalesce(d->'aliases','[]')) <= 6
				and not exists (select from jsonb_array_elements(d->'aliases') a
					where jsonb_typeof(a) <> 'string' or length(a #>> '{}') > 80), false)
		)
		and jsonb_array_length(details) = (select count(distinct d->>'id') from jsonb_array_elements(details) d)
		and ids <@ (array[
			'Q568742', 'Q229367', 'Q23498', 'Q12271', 'Q380313', 'Q11660', 'Q333',
			'Q420', 'Q42515', 'Q77590', 'Q52139', 'Q21198', 'Q172491', 'Q2374463',
			'Q8513', 'Q37732', 'Q7150', 'Q8134', 'Q47307', 'Q483130', 'Q1071',
			'Q1069', 'Q12014035', 'Q309', 'Q8162', 'Q2539', 'Q4006', 'Q395',
			'Q309901', 'Q936', 'Q90', 'Q11633', 'Q413', 'Q178512', 'Q199687',
			'Q170978', 'Q45045', 'Q472', 'Q80993', 'Q12483', 'Q172', 'Q7590',
			'Q1034047', 'Q69883', 'Q24639'
		] || array(select d->>'id' from jsonb_array_elements(details) d))
$$;
