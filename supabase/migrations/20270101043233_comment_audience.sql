-- A live signal tells open tabs to refresh their own totals. Derive the audience
-- from public content, without exposing anyone's inbox or read status.
create function public.comment_audience(comment_id uuid) returns setof uuid
language sql stable security invoker set search_path = '' as $$
	with mine as (
		select m.id, m.parent_id from public.messages m join public.items i on i.id=m.item_id
		where m.id=comment_id and m.author=auth.uid() and m.status='published' and i.status='published'
	)
	select p.author from mine join public.messages p on p.id=mine.parent_id
	where p.status='published' and p.author<>auth.uid()
	union
	select p.id from mine join public.message_texts t on t.message_id=mine.id and t.provenance='original'
	cross join lateral public.mentioned_pages(private.mention_handles(t.body)) h
	join public.profiles p on p.item_id=h.item_id where p.id<>auth.uid()
$$;
revoke all on function public.comment_audience(uuid) from public, anon;
grant execute on function public.comment_audience(uuid) to authenticated;
