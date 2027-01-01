create function public.news_feed(max_results integer default 50) returns setof jsonb
language sql stable security invoker set search_path = '' as $$
	select to_jsonb(r) || jsonb_build_object('reason', e.reason, 'message_id', e.message_id, 'created_at', e.stamp)
	from private.feed_entries(max_results) e join public.revisions r on r.id=e.change_id
	order by e.stamp desc, r.id desc
$$;
create or replace function public.unread_news() returns integer
language sql stable security invoker set search_path = '' as $$
	select (select count(*) from private.team_invitations())::integer +
		count(*)::integer from private.feed_entries(100) entry where entry.stamp > private.news_seen_at()
$$;
revoke all on function public.news_feed(integer) from public, anon;
grant execute on function public.news_feed(integer) to authenticated;
