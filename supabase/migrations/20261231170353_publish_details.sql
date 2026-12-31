-- Save the entire original in one insert, including for clients that only send a summary.
create or replace function private.add_item(item jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	new_id uuid := gen_random_uuid();
begin
	insert into public.items (id, type, is_missing, url, license, created_by)
	values (
		new_id, item ->> 'type', (item ->> 'isMissing')::boolean, item ->> 'url', item ->> 'license', auth.uid()
	);
	insert into public.item_texts (item_id, lang, provenance, title, summary, body, already, todo)
	values (new_id, item ->> 'lang', 'original', item ->> 'title', item ->> 'summary',
		coalesce(item ->> 'body', ''), coalesce(item ->> 'already', ''), coalesce(item ->> 'todo', ''));
	-- "communities" is what the site sent before this file.
	if jsonb_array_length(coalesce(item -> 'spaces', item -> 'communities', '[]')) > 0 then
		perform private.set_spaces(
			new_id, array(select jsonb_array_elements_text(coalesce(item -> 'spaces', item -> 'communities'))),
			item ->> 'lang'
		);
	end if;
	return new_id;
end
$$;

-- Approval now publishes the full draft without a second edit.
create or replace function public.approve_agent_draft(target uuid, expected uuid, maintain boolean) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
	draft jsonb;
	picture text;
	page uuid;
begin
	select d.content, d.image_webp into draft, picture from public.agent_drafts d
	where d.id=target and d.revision=expected for update;
	if not found then perform private.refuse('error.draft.changed'); end if;
	page := public.publish(jsonb_build_object('item', draft, 'maintain', true));
	if picture is not null then perform public.set_item_image(page, null, picture); end if;
	perform public.change_team(page, null, 'owner', draft->>'ownerNetwork', draft->>'ownerHandle');
	perform private.finish_agent_draft(target, expected, null, page);
	return page;
end
$$;
