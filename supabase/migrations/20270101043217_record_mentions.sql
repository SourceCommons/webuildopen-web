create function private.record_mentions() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	page uuid;
	message uuid;
	change bigint;
	writer uuid;
	handles text[];
begin
	if tg_table_name='message_texts' then
		if new.provenance <> 'original' then return null; end if;
		message := new.message_id;
		select m.item_id, m.author into page, writer from public.messages m
			where m.id=message and m.status='published';
		handles := private.mention_handles(new.body);
	else
		if new.provenance not in ('original','reviewed') or
			(tg_op='UPDATE' and new.translated_at is distinct from old.translated_at) then return null; end if;
		page := new.item_id;
		select r.id, r.author into change, writer from public.revisions r where r.item_id=page
			and (case when tg_op='INSERT' then r.kind='created' else r.kind='text_edited' and r.lang=new.lang end)
			order by r.id desc limit 1;
		if change is null then return null; end if;
		select private.mention_handles(string_agg(concat_ws(' ', t.title,t.summary,t.body,t.already,t.todo),' '))
		into handles from public.item_texts t where t.item_id=page and t.provenance in ('original','reviewed');
	end if;
	perform private.sync_mentions(page, message, change, writer, handles);
	return null;
end
$$;
-- Run after record_text so a page edit already has a change id.
create trigger save_page_mentions after insert or update of title, summary, body, already, todo
	on public.item_texts for each row execute function private.record_mentions();
create trigger save_message_mentions after insert or update of body
	on public.message_texts for each row execute function private.record_mentions();
revoke all on function private.record_mentions() from public, anon, authenticated;
