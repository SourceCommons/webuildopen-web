-- Checks the access rules with two real accounts. Paste it in the SQL Editor of
-- Supabase once two people have signed in. It undoes everything it does, and
-- answers with one line per check: every line must say "ok".

do $$
declare
	first_account uuid;
	second_account uuid;
	project uuid;
	request uuid;
	build uuid;
	message uuid;
	direct_id uuid;
	step record;
	touched integer;
	outcome text;
	-- Unlike rows, variables survive when the changes below are undone.
	checks jsonb := '[]';
begin
	select id into first_account from public.profiles order by created_at limit 1;
	select id into second_account from public.profiles order by created_at offset 1 limit 1;
	if second_account is null then
		raise exception 'Two people must have signed in first.';
	end if;

	begin
		-- The first person adds a project, and writes a message.
		perform set_config('request.jwt.claims', json_build_object('sub', first_account, 'role', 'authenticated')::text, true);
		set local role authenticated;
		project := public.publish('{"item": {"type": "project", "isMissing": false, "lang": "en", "title": "Access check", "summary": "Will be undone.", "communities": []}, "maintain": true}');
		request := public.publish('{"item": {"type": "data", "isMissing": true, "lang": "en", "title": "Access check request", "summary": "Will be undone.", "todo": "Find", "communities": ["Access check"]}, "maintain": false}');
		build := public.publish(jsonb_build_object('item', '{"type": "build", "isMissing": false, "lang": "en", "title": "Access check build", "summary": "Will be undone.", "goal": "Done.", "spaces": []}'::jsonb, 'maintain', true, 'sections', jsonb_build_array(request)));
		message := public.add_message(project, 'en', 'Will be undone.');
		insert into public.direct_messages(recipient, lang, body) values (second_account, 'en', 'Will be undone.') returning id into direct_id;
		reset role;

		-- Then each line tries something. "expected" is the number of rows changed or
		-- read, or "refused".
		for step in
			select * from (values
				('visitor',  'cannot read private messages', 'select 1 from public.direct_messages where id = $5', 'refused'),
				('visitor',  'counts a visit', 'select 1 where public.visit_page($1, repeat(''a'',32))=1', '1'),
				('first',    'cannot count the same source twice within a minute', 'select 1 where public.visit_page($1, repeat(''a'',32))=1', '1'),
				('visitor',  'cannot read visit tags', 'select * from private.recent_visits', 'refused'),
				('second',   'cannot increment outside the window check', 'select private.visit_page($1)', 'refused'),
				('visitor',  'cannot react when signed out', 'select public.react($1,''like'')', 'refused'),
				('visitor',  'cannot upvote a comment when signed out', 'select * from public.vote_message($4,true)', 'refused'),
				('second',   'upvotes a comment', 'select 1 from public.vote_message($4,true) where total=1 and mine', '1'),
				('visitor',  'sees the comment total', 'select 1 from public.message_votes($1) where message_id=$4 and total=1 and not mine', '1'),
				('first',    'cannot see comment voters', 'select * from private.message_upvotes', 'refused'),
				('second',   'withdraws a comment vote', 'select 1 from public.vote_message($4,false) where total=0 and not mine', '1'),
				('first',    'reacts to a page', 'select public.react($1,''like'')', '1'),
				('visitor',  'reads the totals', 'select 1 from public.item_cards where id=$1 and visits=1 and likes=1 and my_reaction is null', '1'),
				('second',   'cannot see who reacted', 'select 1 from public.reactions where item_id=$1', '0'),
				('second',   'cannot rewrite totals', 'update public.page_counts set visits=10 where item_id=$1', 'refused'),
				('first',    'changes reaction', 'select public.react($1,''wow'')', '1'),
				('first',    'sees just their choice', 'select 1 from public.item_cards where id=$1 and likes=0 and wows=1 and my_reaction=''wow''', '1'),
				('first',    'removes reaction', 'select public.react($1,null)', '1'),
				('first',    'cannot see read receipts', 'select * from public.unread_messages where message_id = $5', '0'),
				('second',   'has a new message', 'select 1 from public.unread_messages where message_id = $5', '1'),
				('first',    'cannot mark a sent message as read', 'delete from public.unread_messages where message_id = $5', '0'),
				('second',   'marks the message as read', 'delete from public.unread_messages where message_id = $5', '1'),
				('first',    'edits their private message', 'update public.direct_messages set body = ''Edited.'' where id = $5', '1'),
				('second',   'sees the edit', 'select 1 from public.direct_messages where id = $5 and body = ''Edited.''', '1'),
				('second',   'cannot rewrite a received message', 'update public.direct_messages set body = ''x'' where id = $5', '0'),
				('second',   'cannot delete a received message', 'delete from public.direct_messages where id = $5', '0'),
				('first',    'deletes their private message', 'delete from public.direct_messages where id = $5', '1'),
				('first',    'adds an image', 'select public.set_item_image($1, null, ''UklGRi4AAABXRUJQVlA4TCEAAAAvz8JZAAdQrIqUuf8BAEX6/58i+p/63//+97///e//SgEA'')', '1'),
				('visitor',  'sees the image', 'select 1 where public.item_image($1, public.item_image_version($1)) is not null', '1'),
				('visitor',  'cannot remove the image', 'select public.set_item_image($1, public.item_image_version($1), null)', 'refused'),
				('second',   'cannot remove the image', 'select public.set_item_image($1, public.item_image_version($1), null)', 'refused'),
				('visitor',  'reads the project', 'select 1 from public.items where id = $1', '1'),
				('visitor',  'cannot change a text', 'update public.item_texts set title = ''x'' where item_id = $1', 'refused'),
				('visitor',  'cannot read reports', 'select 1 from public.reports', 'refused'),
				('second',   'cannot rewrite the project', 'update public.item_texts set summary = ''Changed.'' where item_id = $1 and lang = ''en''', '0'),
				('second',   'cannot change the address', 'update public.items set url = ''https://example.org/'' where id = $1', '0'),
				('second',   'cannot delete the project', 'delete from public.items where id = $1', '0'),
				('second',   'cannot say what the project uses', 'insert into public.links (from_item, verb, to_item, author) select $1, ''uses'', id, $3 from public.items where id <> $1 limit 1', 'refused'),
				('second',   'cannot take the project over', 'select public.claim($1)', 'refused'),
				('second',   'cannot sign with another name', 'insert into public.messages (item_id, author) values ($1, $2)', 'refused'),
				('second',   'cannot become a moderator', 'insert into public.moderators (profile_id) values ($3)', 'refused'),
				('second',   'cannot rewrite history', 'delete from public.revisions where item_id = $1', 'refused'),
				('visitor',  'cannot close a request', 'select public.move_stage($6, ''closed'', ''solved'', null)', 'refused'),
				('second',   'cannot close the request of someone else', 'select public.move_stage($6, ''closed'', ''solved'', null)', 'refused'),
				('second',   'cannot open a group build they have no part in', 'select public.open_build($6, ''en'', ''Done.'')', 'refused'),
				('second',   'cannot write the stage of a page', 'update public.items set stage = ''build'' where id = $6', 'refused'),
				('second',   'cannot edit a section without being on the team', 'update public.item_texts set summary = ''x'' where item_id = $6 and lang = ''en''', '0'),
				('second',   'cannot tick a task without being on the team', 'select public.check_task($6, 1, ''Find'', true)', 'refused'),
				('visitor',  'cannot tick a task', 'select public.check_task($6, 1, ''Find'', true)', 'refused'),
				('second',   'cannot take a request out of a group build', 'delete from public.links where from_item = $6 and to_item = $7', '0'),
				('second',   'cannot add a request to the group build of someone else', 'insert into public.links (from_item, verb, to_item, author) select id, ''part_of'', $7, $3 from public.items where is_missing and id <> $6 limit 1', 'refused'),
				('first',    'ticks a task', 'select public.check_task($6, 1, ''Find'', true)', '1'),
				('visitor',  'cannot offer a solution', 'insert into public.links (from_item, verb, to_item) values ($1, ''solves'', $6)', 'refused'),
				('second',   'offers a solution', 'insert into public.links (from_item, verb, to_item, author) values ($1, ''solves'', $6, $3)', '1'),
				('first',    'takes a solution out of their request', 'delete from public.links where from_item = $1 and verb = ''solves'' and to_item = $6', '1'),
				('first',    'closes their request', 'select public.move_stage($6, ''closed'', ''solved'', null)', '1'),
				('first',    'opens it again', 'select public.move_stage($6, ''open'', null, null)', '1'),
				('second',   'cannot write the sentence of a community directly', 'update public.community_texts set summary = ''x'' where community_id = ''access-check''', 'refused'),
				('second',   'cannot give themselves a community to run', 'insert into public.community_members (community_id, is_admin) values (''access-check'', true)', 'refused'),
				('second',   'cannot write the drawing of a community directly', 'insert into private.space_backdrops (community_id, picture) values (''access-check'', ''<svg viewBox="0 0 1 1"/>'')', 'refused'),
				('second',   'joins a community', 'insert into public.community_members (community_id) select id from public.communities limit 1', '1'),
				('second',   'cannot sign up someone else', 'insert into public.community_members (community_id, profile_id) select id, $2 from public.communities limit 1', 'refused'),
				('first',    'cannot remove another member', 'delete from public.community_members where profile_id = $3', '0'),
				('visitor',  'cannot join when signed out', 'insert into public.community_members (community_id, profile_id) select id, $2 from public.communities limit 1', 'refused'),
				('first',    'cannot review their own project', 'select public.declare_use($1, ''en'', ''Great.'', null)', 'refused'),
				('visitor',  'cannot review when signed out', 'select public.declare_use($1, ''en'', ''Great.'', null)', 'refused'),
				('second',   'says they use the project', 'select public.declare_use($1, ''en'', null, ''not-theirs.example'')', '1'),
				('visitor',  'reads who uses it, without a domain nobody agreed to', 'select 1 from public.uses_of($1) where profile_id = $3 and domain is null', '1'),
				('first',    'cannot ask for the domain of someone else', 'select private.confirmed_domain($3)', 'refused'),
				('first',    'cannot read the table of uses', 'select 1 from private.uses', 'refused'),
				('first',    'cannot withdraw the use of someone else', 'select public.withdraw_use($1)', 'refused'),
				('visitor',  'cannot reply while signed out', 'select public.add_reply($1,$4,''en'',''Reply'')', 'refused'),
				('second',   'replies to a message', 'select public.add_reply($1,$4,''en'',''Reply'')', '1'),
				('visitor',  'sees the reply in its thread', 'select 1 from public.messages where parent_id=$4', '1'),
				('visitor',  'cannot read personal news', 'select * from public.news_feed()', 'refused'),
				('second',   'cannot read private mention recipients', 'select * from private.mentions', 'refused'),
				('first',    'receives a single link to the reply', 'select 1 from public.news_feed() e join public.messages m on m.id=(e->>''message_id'')::uuid where m.parent_id=$4 and e->>''reason''=''reply''', '1'),
				('second',   'does not receive their own reply', 'select 1 from public.news_feed() e where e->>''reason''=''reply'' and (e->>''item_id'')::uuid=$1', '0'),
				('first',    'cannot nest a second reply level', 'select public.add_reply($1,id,''en'',''Nested'') from public.messages where parent_id=$4', 'refused'),
				('second',   'reports a message', 'insert into public.reports (message_id, reporter) values ($4, $3)', '1'),
				('second',   'reads their own report', 'select 1 from public.reports where message_id = $4', '1'),
				('first',    'cannot read the report of someone else', 'select 1 from public.reports where message_id = $4 and not private.is_moderator()', '0'),
				('first',    'changes the address of their project', 'update public.items set url = ''https://example.org/'' where id = $1', '1'),
				('first',    'rewrites their project', 'update public.item_texts set summary = ''Changed.'' where item_id = $1 and lang = ''en''', '1'),
				('visitor',  'finds the edit in the history', 'select 1 from public.revisions where item_id = $1 and kind = ''text_edited'' and author = $2', '1'),
				('first',    'deletes their project', 'delete from public.items where id = $1', '1')
			) as steps (who, what, statement, expected)
		loop
			begin
				if step.who = 'visitor' then
					perform set_config('request.jwt.claims', '', true);
					set local role anon;
				else
					perform set_config('request.jwt.claims', json_build_object(
						'sub', case step.who when 'first' then first_account else second_account end, 'role', 'authenticated'
					)::text, true);
					set local role authenticated;
				end if;
				execute step.statement using project, first_account, second_account, message, direct_id, request, build;
				get diagnostics touched = row_count;
				outcome := touched::text;
			exception when others then
				outcome := 'refused';
			end;
			reset role;
			checks := checks || jsonb_build_object(
				'what', case step.who when 'visitor' then 'Without an account: ' else 'The ' || step.who || ' account ' end || step.what,
				'result', case when outcome = step.expected then 'ok' else 'FAILED, got ' || outcome end
			);
		end loop;

		select count(*) into touched from pg_class
		where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity;
		checks := checks || jsonb_build_object(
			'what', 'Row level security is on for every table', 'result', case when touched = 0 then 'ok' else 'FAILED' end
		);
		select count(*) into touched from public.profiles p where p::text like '%@%';
		checks := checks || jsonb_build_object(
			'what', 'No email in the public profiles', 'result', case when touched = 0 then 'ok' else 'FAILED' end
		);
		raise exception using errcode = 'UNDO1', message = 'Undo everything above';
	exception when sqlstate 'UNDO1' then
		null;
	end;
	perform set_config('request.jwt.claims', '', false);
	perform set_config('checks.results', checks::text, false);
end
$$;

select what, result
from jsonb_to_recordset(current_setting('checks.results')::jsonb) as checks (what text, result text);
