-- Keep the header count cheap. Only the News page needs the full revision bodies.
create function private.feed_entries(max_results integer)
returns table(change_id bigint, reason text, message_id uuid, stamp timestamptz)
language sql stable security invoker set search_path = '' as $$
	with targets as (
		select distinct on (t.change_id) t.* from private.news_targets() t
		where t.change_id is not null order by t.change_id, (t.reason='reply') desc
	), wanted as (
		select id from public.my_news(max_results)
		union select change_id from targets
	), sources as (
		select * from private.news_messages(array(select id from wanted))
	)
	select r.id, t.reason, s.message_id, coalesce(t.stamp,r.created_at)
	from wanted w join public.revisions r on r.id=w.id join public.items i on i.id=r.item_id
	left join targets t on t.change_id=r.id left join sources s on s.change_id=r.id
	where i.status='published' and r.author is distinct from auth.uid()
		and (s.change_id is null or s.message_id is not null)
	order by coalesce(t.stamp,r.created_at) desc, r.id desc limit least(max_results,200)
$$;
revoke all on function private.feed_entries(integer) from public, anon;
grant execute on function private.feed_entries(integer) to authenticated;
