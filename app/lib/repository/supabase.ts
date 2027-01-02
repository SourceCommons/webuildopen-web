import { z } from "zod";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { supabaseRatings } from "./supabase-ratings";
import {surveyPage} from "../domain/surveys";
import { directory, expertPage, expertNotice } from "../domain/experts";
import { draftContent, hold, preview } from "../http/agent-drafts";
import { changedFields, withCurrent } from "../domain/edits";
import { tagDetails, shownTags } from "../domain/tags";
import { invitationRows, teamRows } from "../domain/team";
import { DomainError } from "../domain/errors";
import { byInterest, duplicateIds, similarItems } from "../domain/search";
import { isResource, type ItemCard, type Link, otherLang, type Profile } from "../domain/types";
import { parsePastedUrl } from "../domain/urls";
import { isMessageKey, type MessageKey } from "../i18n/messages";
import {
	CARD_COLUMNS, cardRows, directRows, spaceRows, foundRows, LINK_COLUMNS, linkRows, MESSAGE_COLUMNS,
	changeRows, messageRows, messageVote, messageVoteRows, PROFILE_COLUMNS, profileRows, REVISION_COLUMNS, revisionRows, useRows,
} from "./supabase-rows";
import { type DraftRow, matches, type Repository } from "./types";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Ids travel in the address of the request, which cannot grow forever. */
const IDS_PER_REQUEST = 60;
/** Where the photos that people send are kept. */
const PHOTOS = "avatars";

function base64(image: ArrayBuffer): string {
	const bytes = new Uint8Array(image);
	let binary = "";
	for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
	return btoa(binary);
}

interface Answer {
	data: unknown;
	error: PostgrestError | null;
}

/**
 * Turns a refusal of the database into one the pages can explain. `forbidden`
 * says what an access rule means in this place.
 */
function check({ data, error }: Answer, forbidden: MessageKey = "error.edit.not_yours"): unknown {
	if (!error) return data;
	if (error.code === "P0001" && isMessageKey(error.message)) throw new DomainError(error.message);
	if (error.code === "42501") throw new DomainError(forbidden);
	if (error.code === "23505") throw new DomainError("error.link.duplicate");
	if (error.code === "22P02") throw new DomainError("error.item.unknown");
	throw new Error(`The database refused: ${error.code} ${error.message}`);
}

async function inBatches<Row>(ids: string[], read: (batch: string[]) => Promise<Row[]>): Promise<Row[]> {
	const valid = [...new Set(ids)].filter((id) => UUID.test(id));
	const batches: Promise<Row[]>[] = [];
	for (let start = 0; start < valid.length; start += IDS_PER_REQUEST) {
		batches.push(read(valid.slice(start, start + IDS_PER_REQUEST)));
	}
	return (await Promise.all(batches)).flat();
}

/**
 * The real register. Every request carries the token of the visitor, so the
 * access rules of the database decide, whatever this code does.
 */
export function createSupabaseRepository(client: SupabaseClient, user: Profile | null, visitKey: (page: string) => Promise<string>, notify?: (account: string) => void): Repository {
	// The comment is already committed. A failed live refresh must not ask the author to post twice.
	const signalComment = async (message: string) => {
		if (!notify) return;
		try {
			const audience = check(await client.rpc("comment_audience", { comment_id: message })) as string[];
			for (const id of audience) notify(id);
		} catch {
			console.error("Comment notification failed");
		}
	};

	let delivery: Promise<void> | undefined;
	const requireUser = (): Profile => {
		if (!user) throw new DomainError("error.signed_out");
		return user;
	};

	const readCards = (ids: string[]) =>
		inBatches(ids, async (batch) =>
			cardRows.parse(check(await client.from("item_cards").select(CARD_COLUMNS).in("id", batch))),
		);

	/** Keeps the order of the ids: it is often the order of relevance. */
	const cardsInOrder = async (ids: string[]): Promise<ItemCard[]> => {
		const cards = new Map((await readCards(ids)).map((card) => [card.id, card]));
		return ids.flatMap((id) => cards.get(id) ?? []);
	};

	const requireCard = async (id: string): Promise<ItemCard> => {
		const [card] = await readCards([id]);
		if (!card) throw new DomainError("error.item.unknown");
		return card;
	};

	const cardsFrom = async (name: string, parameters: Record<string, unknown>) =>
		cardsInOrder(foundRows.parse(check(await client.rpc(name, parameters))));

	const ratings = supabaseRatings(
		async (name, parameters) => check(await client.rpc(name, parameters)),
		(bucket) => {
			const files = client.storage.from(bucket);
			return {
				async put(path, content, size) {
					// The announced size is the one sent: a longer or shorter file is refused.
					const { error } = await files.upload(path, content.pipeThrough(new FixedLengthStream(size)), { contentType: "application/octet-stream" });
					return !error;
				},
				async get(path) {
					const { data, error } = await files.download(path).asStream();
					return error ? null : data;
				},
				remove: async (paths) => !(await files.remove(paths)).error,
			};
		},
		user !== null, !!user?.superadmin,
	);

	return {
		ratings,
		surveys: {
			async read(work,mode) {
				return surveyPage.parse(check(await client.rpc("survey_read",{work,mode})));
			},
			async save(work,payload) {
				check(await client.rpc("survey_write",{work,command:"save",payload}));
			},
			async answer(work,version,answers) {
				check(await client.rpc("survey_write",{work,command:"answer",payload:{version,answers}}));
			},
		},
		experts: {
			async code(address_input,code_input,locale) {
				return z.enum(["verified","sent","invalid"]).parse(check(await client.rpc("work_email_code",{address_input,code_input,locale})));
			},
			async changeExpertise(person, field, remove) {
				check(await client.rpc("change_expertise", { person_id:person, french:field.fr, english:field.en, removing:remove }));
			},
			async directory() {
				return directory.parse(check(await client.rpc("account_directory")));
			},
			async read(build, mode) {
				return expertPage.parse(check(await client.rpc("expert_page", { build, mode })));
			},
			async news() {
				return z.array(expertNotice).parse(check(await client.rpc("expert_news")));
			},
			async receive() {
				if (!user) return;
				delivery ??= (async () => {
					const { error } = await client.rpc("receive_expert_invitations");
					if (error) console.error("Expert invitation delivery deferred", error.code);
				})();
				await delivery;
			},
			async save(build, config, invite) {
				check(await client.rpc("save_expert_settings", { build, config: {
					...config, targets: { ...config.targets, ...invite },
				} }));
			},
			async submit(build, entry, photo) {
				return z.enum(["published", "pending"]).parse(check(await client.rpc("submit_opinion", {
					build, entry, picture: photo ? base64(photo) : null,
				})));
			},
			async review(build, entry, decision, affiliation) {
				check(await client.rpc("review_opinion", { build, entry, decision, affiliation }));
			},
			async photo(id) {
				const content = z.string().nullable().parse(check(await client.rpc("expert_photo", { entry: id })));
				return content ? Uint8Array.from(atob(content), char => char.charCodeAt(0)).buffer : null;
			},
		},
		async draftInbox() {
			if (!user) return null;
			const role = check(await client.from("superadmins").select("accepting").maybeSingle()) as { accepting: boolean } | null;
			if (!role) return null;
			const result = await client.from("agent_drafts").select("id", { count: "exact", head: true });
			check(result);
			return { ...role, count: result.count ?? 0 };
		},
		async setDraftKey(hash) {
			const updated = check(await client.from("superadmins").update({ key_hash: hash })
				.eq("profile_id", requireUser().id).select("profile_id").maybeSingle());
			if (!updated) throw new DomainError("error.edit.not_yours");
		},
		async unassignedProjects() {
			const result = await client.from("unassigned_projects").select("item_id:id")
				.order("created_at", { ascending: false }).order("id");
			// Keep the draft inbox working until the database migration reaches the API.
			if (result.error?.code === "PGRST205") return [];
			return cardsInOrder(foundRows.parse(check(result)));
		},
		async assignProject(item, names, lang) {
			requireUser();
			check(await client.rpc("assign_project", { item, names, lang }));
		},
		async listDrafts() {
			return check(await client.from("agent_drafts").select("id,revision,image_source,hold_id,title:content->>title,summary:content->>summary,lang:content->>lang,created:created_at,ownerNetwork:content->>ownerNetwork,ownerHandle:content->>ownerHandle,type:content->>type,isMissing:content->isMissing")
				.order("created_at", { ascending: false })) as DraftRow[];
		},
		async holdProject(target, expected, assignment) {
			check(await client.rpc("hold_project", { target, expected, network:assignment?.network ?? null,
				identifier:assignment?.identifier ?? null, request_id:assignment?.request ?? null }));
		},
		async heldProjects(request_id, id) {
			return z.array(preview).parse(check(await client.rpc("held_projects", {request_id, preview:id ?? null})));
		},
		async claimProject(id) {
			return requireCard(z.uuid().parse(check(await client.rpc("claim_project", {preview:id}))));
		},
		async getDraft(id) {
			const row = check(await client.from("agent_drafts").select("id,revision,content,review_note,image_source,hold_id,hold_network,hold_identifier,hold_request").eq("id", id).maybeSingle()) as
				{ hold_id: string | null; hold_network: string; hold_identifier: string; hold_request:string | null; id: string; revision: string; content: unknown; review_note: string | null; image_source: string | null } | null;
			return row && { ...row, hold: row.hold_id ? hold.parse({ id:row.hold_id, network:row.hold_network,
				identifier:row.hold_identifier, request:row.hold_request }) : null, content: draftContent.safeParse(row.content).data ?? null };
		},
		async saveDraft(id, revision, content) {
			const query = client.from("agent_drafts").update({ content });
			if (!check(await query.eq("id", id).eq("revision", revision).select("id").maybeSingle())) {
				throw new DomainError("error.draft.changed");
			}
		},
		async draftImage(id, revision) {
			const row = check(await client.from("agent_drafts").select("image_webp").eq("id", id)
				.eq("revision", revision).maybeSingle()) as { image_webp: string | null } | null;
			return row?.image_webp ? Uint8Array.from(atob(row.image_webp), c => c.charCodeAt(0)).buffer : null;
		},
		async removeDraftImage(id, revision) {
			const row = check(await client.from("agent_drafts").update({ image_webp: null, image_source: null })
				.eq("id", id).eq("revision", revision).select("id").maybeSingle());
			if (!row) throw new DomainError("error.draft.changed");
		},
		async rejectDraft(id, revision, reason) {
			check(await client.rpc("reject_agent_draft", { target: id, expected: revision, reason }));
		},
		async recentRefusals() {
			return check(await client.from("agent_draft_refusals").select("id,title,rejected_at,reason")
				.order("rejected_at", { ascending: false }).limit(20)) as { id: string; title: string; rejected_at: string; reason: string }[];
		},
		async approveDraft(id, revision, selection) {
			const args = { target: id, expected: revision };
			const response = selection
				? await client.rpc("approve_tagged_draft", { ...args, ids: selection, details: tagDetails(selection) })
				: await client.rpc("approve_agent_draft", { ...args, maintain: true });
			return requireCard(String(check(response)));
		},

		async team(page) {
			return teamRows.parse(check(await client.rpc("page_team", { work: page })));
		},

		async changeTeam(page, change) {
			requireUser();
			check(await client.rpc("change_team", {
				work: page, member: change.member, operation: change.operation,
				network: change.member === null ? change.network : null,
				identifier: change.member === null ? change.identifier : null,
			}));
		},

		async invitations() {
			return invitationRows.parse(check(await client.rpc("team_invitations")));
		},

		async answerTeam(invitation, accept) {
			requireUser();
			check(await client.rpc("answer_team", {
				invitation: invitation.id, accept, expected_role: invitation.role, shown: invitation.visible,
			}));
		},

		async visit(page) {
			return Number(check(await client.rpc("visit_page", { page, source_key: await visitKey(page) })));
		},

		async react(page, reaction) {
			requireUser();
			if (!UUID.test(page)) throw new DomainError("error.item.unknown");
			check(await client.rpc("react", { page, reaction }));
		},

		async findItem(lang, slug) {
			const [texts, former] = await Promise.all([
				client.from("item_texts").select("item_id, lang").eq("slug", slug),
				client.from("slug_redirects").select("item_id").eq("slug", slug).eq("lang", lang),
			]);
			const rows = check(texts) as { item_id: string; lang: string }[];
			const here = rows.find((row) => row.lang === lang);
			if (here) return { item: await requireCard(here.item_id) };
			const [redirect] = foundRows.parse(check(former));
			// The address of the other language also leads to the right page.
			const moved = redirect ?? rows.find((row) => row.lang === otherLang(lang))?.item_id;
			return moved ? { movedTo: (await requireCard(moved)).slugs.en } : null;
		},

		async getItems(ids) {
			return new Map((await readCards(ids)).map((card) => [card.id, card]));
		},

		async tagProjects() {
			// Read only published texts, in pages smaller than the PostgREST row cap.
			const rows = z.array(z.object({
				id: z.string(), tags: z.array(z.string()).transform(shownTags),
				texts: z.array(z.object({ title: z.string(), summary: z.string() })),
			}));
			const result = [];
			for (let offset = 0; ; offset += 500) {
				const batch = rows.parse(check(await client.from("item_cards").select("id,tags,texts")
					.eq("is_missing", false).neq("tags", "{}").order("id").range(offset, offset + 499)));
				result.push(...batch);
				if (batch.length < 500) return result;
			}
		},

		async listItems({ missing, types, space, anyTags, stage, newest }) {
			let query = client.from("item_cards").select(CARD_COLUMNS);
			if (stage === "closed") query = query.not("outcome", "is", null);
			else if (stage !== "any") query = query.is("outcome", null);
			if (stage === "request") query = query.eq("is_missing", true);
			else if (stage === "build") query = query.eq("type", "build");
			else if (stage === "live") query = query.eq("stage", "live");
			if (missing !== undefined) query = query.eq("is_missing", missing);
			// A project is also found under each kind of resource it offers.
			const offered = types?.filter(isResource);
			if (types && offered?.length) query = query.or(`type.in.(${types.join()}),offers.ov.{${offered.join()}}`);
			else if (types) query = query.in("type", [...types]);
			if (anyTags) query = query.overlaps("tags", anyTags);
			if (space) query = query.contains("communities", [space]);
			query = query.order("created_at", { ascending: false }).order("id");
			return byInterest(cardRows.parse(check(await (newest ? query.limit(newest) : query))));
		},

		async searchItems(query, autocomplete) {
			const address = parsePastedUrl(query);
			if (autocomplete && !address && !query.includes("*")) {
				const part = query.replace(/[\\%_]/g, "\\$&");
				// Reserve places for exact titles and prefixes even if a common word occurs in hundreds of names.
				const byTitle = async (pattern: string) => foundRows.parse(check(await client.from("item_texts")
					.select("item_id").neq("provenance", "pending").ilike("title", pattern).order("title").limit(16)));
				const [prefixes, anywhere] = await Promise.all([byTitle(`${part}%`), byTitle(`%${part}%`)]);
				const ids = prefixes.concat(anywhere);
				if (ids.length) return cardsInOrder([...new Set(ids)]);
			}
			return address ? cardsFrom("items_at", { address }) : cardsFrom("search_items", { query });
		},

		async duplicateItems(title, types) {
			// Word search can miss a partial name. Read only public titles and fetch the winning cards.
			const titles: { id: string; title: string }[] = [];
			const size = 500;
			for (;;) {
				const result = await client.from("item_texts").select("id:item_id,title,items!inner()", { count: "exact" })
					.neq("provenance", "pending").in("items.type", types)
					.order("item_id").order("lang").range(titles.length, titles.length + size - 1);
				const rows = check(result) as typeof titles;
				titles.push(...rows);
				if (!rows.length || titles.length >= (result.count ?? titles.length)) break;
			}
			return cardsInOrder(duplicateIds(title, titles));
		},

		async similarItems(title, filter) {
			// The database casts a wide net, then the same ranking as the demo applies.
			const cards = await cardsFrom("items_like", { title });
			return similarItems(cards.filter((card) => matches(card, filter)), title);
		},

		async itemsByTitle(titles) {
			return titles.length > 0 ? cardsFrom("items_titled", { titles }) : [];
		},

		mentionSuggestions(query, peopleOnly) {
			return cardsFrom(peopleOnly ? "people_suggestions" : "mention_suggestions", { query });
		},

		async mentionedPages(handles) {
			const rows = check(await client.rpc("mentioned_pages", { handles })) as { handle: string; item_id: string }[];
			const items = await this.getItems(rows.map(row => row.item_id));
			const found = new Map<string, ItemCard>();
			for (const row of rows) {
				const item = items.get(row.item_id);
				if (item) found.set(row.handle, item);
			}
			return found;
		},

		async mentionsOf(target) {
			const rows = check(await client.rpc("mentions_of", { target })) as { item_id: string; message_id: string | null }[];
			return rows.map(row => ({ itemId: row.item_id, messageId: row.message_id }));
		},

		async linksOf(ids) {
			const links = await inBatches(ids, async (batch) => {
				const list = `(${batch.join(",")})`;
				const answer = await client.from("links").select(LINK_COLUMNS)
					.or(`from_item.in.${list},to_item.in.${list}`).order("created_at").order("id");
				return linkRows.parse(check(answer));
			});
			return [...new Map(links.map((link): [string, Link] => [link.id, link])).values()];
		},

		async taskIds(items) {
			const result: Record<string, string[]> = {};
			if (!items.length) return result;
			const answer = await client.from("request_tasks").select("item_id,id,place").in("item_id", items).order("place");
			for (const row of check(answer) as {item_id: string; id: string; place: number}[]) {
				(result[row.item_id] ??= [])[row.place - 1] = row.id;
			}
			return result;
		},

		async messageTasks(ids) {
			const rows = await inBatches(ids, async batch => check(await client.from("messages")
				.select("id,task_id").in("id", batch).not("task_id", "is", null)) as { id: string; task_id: string }[]);
			return new Map(rows.map(row => [row.id, row.task_id]));
		},

		async messagesOf(itemId, taskId) {
			const query = client.from("messages").select(MESSAGE_COLUMNS).eq("item_id", itemId);
			const answer = await (taskId ? query.eq("task_id", taskId) : query.is("task_id", null)).order("created_at").order("id");
			return messageRows.parse(check(answer));
		},

		async messageVotes(page) {
			const rows = messageVoteRows.parse(check(await client.rpc("message_votes", { page })));
			return new Map(rows.map(({ message_id, total, mine }) => [message_id, { total, mine }]));
		},

		async voteMessage(target, enabled) {
			requireUser();
			if (!UUID.test(target)) throw new DomainError("error.message.unknown");
			return messageVote.parse(check(await client.rpc("vote_message", { target, enabled }).single()));
		},

		async historyOf(itemId) {
			const answer = await client.from("revisions").select(REVISION_COLUMNS)
				.or(`item_id.eq.${itemId},other_item.eq.${itemId}`).order("id", { ascending: false });
			return revisionRows.parse(check(answer));
		},

		async recentChanges(limit) {
			const answer = await client.from("revisions").select(REVISION_COLUMNS)
				.order("id", { ascending: false }).limit(limit);
			return revisionRows.parse(check(answer));
		},

		async lastChanges() {
			const answer = await client.from("revisions").select("item_id, created_at").order("id", { ascending: false }).limit(1000);
			// The newest comes first: written last, it stays.
			return new Map(changeRows.parse(check(answer)).toReversed().map((row) => [row.item_id, row.created_at]));
		},

		async news(limit) {
			return user ? revisionRows.parse(check(await client.rpc("news_feed", { max_results: limit }))) : [];
		},

		async unreadNews() {
			return user ? Number(check(await client.rpc("unread_news"))) : 0;
		},

		async markNewsRead() {
			requireUser();
			check(await client.rpc("read_news"));
		},

		async spaces(ids) {
			if (ids?.length === 0) return [];
			let query = client.from("space_cards").select("id, uses, members, efforts, backdrop, texts");
			if (ids) query = query.in("id", ids);
			return spaceRows.parse(check(await query.order("uses", { ascending: false }).order("id").limit(200)));
		},

		async findSpace(slug) {
			const texts = check(await client.from("community_texts").select("community_id").eq("slug", slug).limit(1));
			const id = (texts as { community_id: string }[])[0]?.community_id;
			if (!id) return null;
			return spaceRows.parse(check(await client.from("space_cards").select("*").eq("id", id)))[0] ?? null;
		},

		async profiles(ids) {
			const profiles = await inBatches(ids, async (batch) =>
				profileRows.parse(
					check(await client.from("profiles").select(PROFILE_COLUMNS).in("id", batch)),
				),
			);
			return new Map(profiles.map((profile) => [profile.id, profile]));
		},

		async spacesOf(profileId) {
			if (!UUID.test(profileId)) return [];
			const answer = await client.from("community_members").select("community_id")
				.eq("profile_id", profileId).order("created_at").order("community_id");
			return (check(answer) as { community_id: string }[]).map((row) => row.community_id);
		},

		async deleteSpace(spaceId) {
			requireUser();
			check(await client.rpc("delete_space", { space: spaceId }));
		},

		async describeSpace(space, { fr, en }) {
			requireUser();
			check(await client.rpc("describe_space", { space, fr, en }));
		},

		async membersOf(spaceId) {
			const rows = check(await client.from("community_members").select("profile_id, is_admin")
				.eq("community_id", spaceId).order("created_at").order("profile_id").limit(1000)) as { profile_id: string; is_admin: boolean }[];
			return rows.map((row) => ({ id: row.profile_id, admin: row.is_admin }));
		},

		async nameSpaceAdmin(space, member, named) {
			requireUser();
			if (!UUID.test(member)) throw new DomainError("error.space.member");
			check(await client.rpc("name_space_admin", { space, member, named }));
		},

		async leaveOut(space, item) {
			requireUser();
			check(await client.rpc("leave_out", { space, item }));
		},

		backdrops: {
			async version(build) {
				return check(await client.rpc("build_backdrop_version", { build })) as string | null;
			},
			async get(build, requested) {
				if (!UUID.test(build) || !UUID.test(requested)) return null;
				return check(await client.rpc("build_backdrop", { build, requested })) as string | null;
			},
			async save(build, previous, picture) {
				requireUser();
				check(await client.rpc("set_build_backdrop", { build, previous, picture }));
			},
		},

		async join(spaceId, joined) {
			const me = requireUser();
			const table = client.from("community_members");
			const answer = joined
				? await table.insert({ community_id: spaceId, profile_id: me.id })
				: await table.delete().eq("community_id", spaceId).eq("profile_id", me.id);
			// Joining twice changes nothing.
			if (answer.error?.code !== "23505") check(answer);
		},

		async usesOf(itemId) {
			return useRows.parse(check(await client.rpc("uses_of", { work: itemId }))).toSorted((a, b) => a.at.localeCompare(b.at));
		},

		async myDomain() {
			return user ? check(await client.rpc("my_domain")) as string | null : null;
		},

		async declareUse(itemId, { lang, text, domain }) {
			requireUser();
			check(await client.rpc("declare_use", { work: itemId, lang, body: text, shown_domain: domain }), "error.item.unknown");
		},

		async withdrawUse(itemId) {
			requireUser();
			check(await client.rpc("withdraw_use", { work: itemId }));
		},

		async takenDrawings() {
			requireUser();
			return new Set(check(await client.rpc("taken_drawings")) as number[]);
		},

		async deleteAccount() {
			const me = requireUser();
			const files = check(await client.rpc("my_avatar_files")) as string[];
			if (files.length) {
				if (!files.every((name) => name.startsWith(me.id + "/"))) throw new DomainError("error.account.delete");
				const { error } = await client.storage.from(PHOTOS).remove(files);
				if (error) throw new DomainError("error.account.delete");
			}
			const prompts = check(await client.rpc("my_prompt_files", { target: null })) as string[];
			if (prompts.length && (await client.storage.from("prompt-files").remove(prompts)).error) throw new DomainError("error.account.delete");
			check(await client.rpc("delete_account"));
		},

		async photoOf(profileId) {
			if (!UUID.test(profileId)) return null;
			const [found] = check(await client.rpc("photo_of", { profile: profileId })) as { address: string; is_shown: boolean }[];
			if (!found) return null;
			const isOwnFile = !found.address.startsWith("https://");
			return {
				address: isOwnFile ? client.storage.from(PHOTOS).getPublicUrl(found.address).data.publicUrl : `${found.address}?s=192`,
				isShown: found.is_shown,
			};
		},

		async maintainedItems() {
			if (!user) return [];
			const answer = await client.from("item_maintainers").select("item_id")
				.eq("profile_id", user.id).order("created_at").order("item_id");
			return cardsInOrder(foundRows.parse(check(answer)));
		},

		async reportedMessages() {
			if (!user) return new Set();
			const answer = await client.from("reports").select("message_id").eq("reporter", user.id);
			return new Set((check(answer) as { message_id: string }[]).map((row) => row.message_id));
		},

		async publish({ item, ...rest }, image) {
			const submission = { ...rest, item: { ...item, tagDetails: tagDetails(item.tags ?? []) } };
			requireUser();
			const result = image
				? await client.rpc("publish_with_image", { submission, picture: base64(image) })
				: await client.rpc("publish", { submission });
			return requireCard(String(check(result, "error.link.not_yours")));
		},

		images: {
			async version(item) {
				return check(await client.rpc("item_image_version", { item })) as string | null;
			},
			async get(item, requested) {
				if (!UUID.test(item) || !UUID.test(requested)) return null;
				const encoded = check(await client.rpc("item_image", { item, requested })) as string | null;
				return encoded ? Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)).buffer : null;
			},
			async save(item, previous, image) {
				requireUser();
				check(await client.rpc("set_item_image", { item, previous, picture: image ? base64(image) : null }));
			},
		},

		async editText(itemId, lang, fields) {
			requireUser();
			const item = await requireCard(itemId);
			const { title, summary, body, already, todo, goal = "" } = withCurrent(item, lang, fields);
			changedFields(item, lang, { title, summary, body, already, todo, goal });
			const answer = await client.from("item_texts").update({ title, summary, body, already, todo, goal })
				.eq("item_id", itemId).eq("lang", lang).select("item_id");
			// Someone else's page is out of reach: nothing is changed, nothing comes back.
			if (foundRows.parse(check(answer)).length === 0) throw new DomainError("error.edit.not_yours");
			return requireCard(itemId);
		},

		async editAddress(itemId, { url, license, offers }) {
			requireUser();
			const item = await requireCard(itemId);
			const sameOffers = !offers || offers.toSorted().join() === (item.offers ?? []).toSorted().join();
			if (sameOffers && item.url === url && item.license === license) throw new DomainError("error.edit.nothing");
			// Someone else's item is out of reach: nothing is changed, nothing comes back.
			const answer = await client.from("items").update({ url, license, offers }).eq("id", itemId).select("id");
			if ((check(answer) as unknown[]).length === 0) throw new DomainError("error.edit.not_yours");
		},

		async saveProfile(lang, profile) {
			const { itemId } = requireUser();
			if (!itemId) throw new DomainError("error.item.unknown");
			check(await client.rpc("save_profile", { lang, ...profile }));
			return requireCard(itemId);
		},

		async setPhoto(photo) {
			const me = requireUser();
			const folder = client.storage.from(PHOTOS);
			const file = photo ? `${crypto.randomUUID()}.webp` : null;
			if (photo) {
				const { error } = await folder.upload(`${me.id}/${file}`, photo, { contentType: "image/webp" });
				if (error) throw new Error(`Keeping a photo failed: ${error.message}`);
			}
			const former = check(await client.rpc("set_photo", { file })) as string | null;
			if (!former) return;
			const { error } = await folder.remove([former]);
			if (error) console.error(`Removing a former photo failed: ${error.message}`);
		},

		async deleteItem(itemId) {
			requireUser();
			check(await client.rpc("delete_item", { item: itemId }));
		},

		async setTags(item, ids) {
			requireUser();
			check(await client.rpc("set_tags", { item, ids, details: tagDetails(ids) }));
		},

		async setSpaces(itemId, names, lang) {
			requireUser();
			check(await client.rpc("set_spaces", { item: itemId, names, lang }));
		},

		async addLink({ from, verb, to, origin }) {
			const me = requireUser();
			const answer = await client.from("links")
				.insert({ from_item: from, verb, to_item: to, origin, author: me.id });
			const claiming = to === me.itemId ? "error.link.has_maintainer" : "error.link.only_yourself";
			check(answer, verb === "maintained_by" ? claiming : "error.link.not_yours");
		},

		async removeLink(linkId, verb) {
			requireUser();
			const answer = await client.from("links").delete().eq("id", linkId).eq("verb", verb).neq("verb", "maintained_by").select("id");
			if ((check(answer) as unknown[]).length === 0) throw new DomainError("error.link.gone");
		},

		async confirmUse(projectId, itemId) {
			requireUser();
			check(await client.rpc("confirm_use", { project: projectId, item: itemId }));
		},

		async markBuilt(itemId, { url, type, license }) {
			requireUser();
			check(await client.rpc("mark_built", { item: itemId, url, type, license }), "error.built.not_yours");
		},

		async checkTask(item, { place, label, done }) {
			requireUser();
			check(await client.rpc("check_task", { item, place, label, done }));
		},

		async moveStage(item, { to, outcome = null, url = null }) {
			requireUser();
			check(await client.rpc("move_stage", { item, target: to, outcome, address: url }));
		},

		async claim(itemId) {
			requireUser();
			check(await client.rpc("claim", { item: itemId }), "error.link.has_maintainer");
		},

		async addMessage(itemId, { lang, text, parentId, taskId }) {
			requireUser();
			if (parentId && !UUID.test(parentId)) throw new DomainError("error.message.unknown");
			const args = { item: itemId, lang, body: text };
			const answer = taskId ? await client.rpc("add_task_message", { ...args, task: taskId, parent: parentId ?? null })
				: parentId ? await client.rpc("add_reply", { ...args, parent: parentId }) : await client.rpc("add_message", args);
			const id = String(check(answer, "error.item.unknown"));
			if (parentId || text.includes("@")) await signalComment(id);
			return id;
		},

		async editMessage(messageId, text, lang) {
			requireUser();
			const answer = await client.from("message_texts").update({ body: text, lang })
				.eq("message_id", messageId).eq("provenance", "original").select("message_id");
			if (!(check(answer) as unknown[]).length) throw new DomainError("error.message.unknown");
			if (text.includes("@")) await signalComment(messageId);
		},

		async unreadBySender() {
			await this.experts.receive();
			return user ? check(await client.rpc("unread_by_sender")) as Record<string, number> : {};
		},

		async markMessagesRead(ids) {
			const me = requireUser();
			if (!ids.length) return false;
			const removed = check(await client.from("unread_messages").delete().eq("recipient", me.id)
				.in("message_id", ids).select("message_id")) as unknown[];
			return removed.length > 0;
		},

		async conversations() {
			requireUser();
			const rows = check(await client.rpc("my_conversations")) as { partner: string; last_at: string }[];
			return rows.map(({ partner, last_at }) => ({ partner, at: last_at }));
		},

		async privateMessages(partner, offset, limit) {
			const me = requireUser();
			if (!UUID.test(partner) || partner === me.id) return [];
			const result = await client.from("direct_messages")
				.select("id,sender,recipient,lang,body,created_at,edited_at,translations")
				.or(`and(sender.eq.${me.id},recipient.eq.${partner}),and(sender.eq.${partner},recipient.eq.${me.id})`)
				.order("created_at", { ascending: false }).order("id").range(offset, offset + limit - 1);
			return directRows.parse(check(result));
		},

		async sendPrivate(partner, lang, text) {
			requireUser();
			check(await client.from("direct_messages").insert({ recipient: partner, lang, body: text }), "error.message.unknown");
		},

		async editPrivate(partner, id, text, lang) {
			const me = requireUser();
			const answer = await client.from("direct_messages").update({ body: text, lang })
				.eq("id", id).eq("sender", me.id).eq("recipient", partner).select("id");
			if (!(check(answer) as unknown[]).length) throw new DomainError("error.message.unknown");
		},

		async deletePrivate(partner, id) {
			const me = requireUser();
			const answer = await client.from("direct_messages").delete()
				.eq("id", id).eq("sender", me.id).eq("recipient", partner).select("id");
			if (!(check(answer) as unknown[]).length) throw new DomainError("error.message.unknown");
		},

		async deleteMessage(messageId) {
			const me = requireUser();
			const query = client.from("messages").delete().eq("id", messageId);
			const answer = await (me.superadmin ? query : query.eq("author", me.id)).select("id");
			if ((check(answer) as unknown[]).length === 0) throw new DomainError("error.message.unknown");
		},

		async report(messageId, reason) {
			const me = requireUser();
			const answer = await client.from("reports")
				.insert({ message_id: messageId, reporter: me.id, reason });
			// Reporting twice changes nothing.
			if (answer.error?.code !== "23505") check(answer, "error.message.unknown");
		},
	};
}
