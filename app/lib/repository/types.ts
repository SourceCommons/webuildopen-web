import type { AgentDraft, DraftContent, Hold, Preview } from "../http/agent-drafts";
import { type Move, type Outcome, type Stage, stageOf } from "../domain/stages";
import type { Task } from "../domain/tasks";
import type { Invitation, TeamMember, TeamChange } from "../domain/team";
import type {
	Space, Item, ItemCard, ItemFields, ItemType, Lang, Link, LinkOrigin, Message, MessageVotes, Profile, ResourceType, Reaction,
	Revision, Use, Verb, WritingLang,
} from "../domain/types";

export interface ItemFilter {
	/** Only missing pieces, or only things that exist. Both when left out. */
	missing?: boolean;
	/** A project is also found under each kind of resource it offers. */
	types?: readonly ItemType[];
	space?: string;
	anyTags?: string[];
	/** Where the page stands. What is closed is left out unless this asks for it. */
	stage?: Stage | "any";
	/** Only the newest ones, when a page needs a few. */
	newest?: number;
}

export function matches(item: Item, filter: ItemFilter): boolean {
	return (
		(filter.stage === "any" || (filter.stage ? stageOf(item) === filter.stage : !item.outcome)) &&
		(filter.missing === undefined || item.isMissing === filter.missing) &&
		(filter.types === undefined || filter.types.includes(item.type) || !!item.offers?.some((type) => filter.types?.includes(type))) &&
		(filter.anyTags === undefined || filter.anyTags.some(id => item.tags?.includes(id))) &&
		(filter.space === undefined || item.spaces.includes(filter.space))
	);
}

export interface NewItem {
	type: ItemType;
	isMissing: boolean;
	lang: WritingLang;
	title: string;
	summary: string;
	body?: string;
	already?: string;
	todo?: string;
	/** How everyone will know that a request or a group build is done. */
	goal?: string;
	/** What a project lets others reuse. */
	offers?: ResourceType[];
	url: string | null;
	license: string | null;
	/** Names as typed. The ones that nobody used yet become new spaces. */
	spaces: string[];
	tags?: string[];
}

/** What the add page publishes, in one go. */
export interface Submission {
	item: NewItem;
	/** The person publishing also looks after it. */
	maintain: boolean;
	/** For a missing piece: the project of this person that needs it. */
	forProject?: string;
	/** For a new project: the request it needs answered. */
	need?: { existing: string };
	/** For a project or a resource: the request it offers a solution to. */
	forRequest?: string;
	/** For a missing piece: the group build it becomes a section of. */
	forBuild?: string;
	/** For a group build: the requests it gathers from the start. */
	sections?: string[];
}

export interface ProfileFields {
	name: string;
	summary: string;
	body: string;
	url: string | null;
	/** Null means their photo, or a drawing picked for them. */
	drawing: number | null;
}

export interface NewLink {
	from: string;
	verb: Verb;
	to: string;
	origin: LinkOrigin;
}

export type FoundItem = { item: ItemCard } | { movedTo: string };

export interface DirectMessage extends Omit<Message, "itemId"> {
	recipient: string;
	edited: boolean;
}

/**
 * Everything the pages may read or change. One repository serves one request,
 * on behalf of one visitor: changes are always signed by the person signed in,
 * and refusals are thrown as DomainError.
 */
/** A line of the private inbox of agent drafts. */
export interface DraftRow {
	hold_id?: string | null;
	id: string; title: string; summary: string; lang: DraftContent["lang"]; created: string; ownerNetwork: string; ownerHandle: string;
	type: DraftContent["type"]; isMissing: boolean; revision: string; image_source: string | null;
}

export interface Repository {
	ratings: import("../domain/ratings").Ratings;
	surveys: import("../domain/surveys").Surveys;
	experts: import("../domain/experts").Experts;
	draftInbox(): Promise<{ accepting: boolean; count: number } | null>;
	setDraftKey(hash: string | null): Promise<void>;
	listDrafts(): Promise<DraftRow[]>;
	unassignedProjects(): Promise<ItemCard[]>;
	assignProject(itemId: string, names: string[], lang: Lang): Promise<void>;
	holdProject(id: string, revision: string, assignment: Omit<Hold,"id"> | null): Promise<void>;
	heldProjects(request: string | null, preview?: string): Promise<Preview[]>;
	claimProject(id: string): Promise<ItemCard>;
	getDraft(id: string): Promise<AgentDraft | null>;
	saveDraft(id: string, revision: string, content: DraftContent): Promise<void>;
	draftImage(id: string, revision: string): Promise<ArrayBuffer | null>;
	removeDraftImage(id: string, revision: string): Promise<void>;
	rejectDraft(id: string, revision: string, reason: string): Promise<void>;
	recentRefusals(): Promise<{ id: string; title: string; rejected_at: string; reason: string }[]>;
	approveDraft(id: string, revision: string, tags?: string[]): Promise<ItemCard>;
	team(page: string): Promise<TeamMember[]>;
	changeTeam(page: string, change: TeamChange): Promise<void>;
	invitations(): Promise<Invitation[]>;
	answerTeam(invitation: Invitation, accept: boolean): Promise<void>;
	visit(item: string): Promise<number>;
	react(item: string, choice: Reaction | null): Promise<void>;
	/** Finds an item from its name in one language. A page that moved answers with its English address. */
	findItem(lang: Lang, slug: string): Promise<FoundItem | null>;
	getItems(ids: string[]): Promise<Map<string, ItemCard>>;
	/** What most projects need or use first, then the newest. */
	tagProjects(): Promise<{ id: string; tags: string[]; texts: { title: string; summary: string }[] }[]>;
	listItems(filter: ItemFilter): Promise<ItemCard[]>;
	setTags(itemId: string, ids: string[]): Promise<void>;
	/** Missing pieces and existing things together, best match first. */
	searchItems(query: string, autocomplete?: boolean): Promise<ItemCard[]>;
	/** Close names to check before publishing, in any language. */
	duplicateItems(title: string, types: readonly ItemType[]): Promise<ItemCard[]>;
	/** Related results when a search has no direct match. */
	similarItems(title: string, filter: ItemFilter): Promise<ItemCard[]>;
	/** The items whose title is exactly this one, in any language. */
	itemsByTitle(titles: string[]): Promise<ItemCard[]>;
	mentionSuggestions(query: string, peopleOnly?: boolean): Promise<ItemCard[]>;
	mentionedPages(handles: string[]): Promise<Map<string, ItemCard>>;
	/** One reference per page or discussion, newest first. */
	mentionsOf(target: string): Promise<{ itemId: string; messageId: string | null }[]>;
	/** Every link that starts from or leads to one of these items. */
	linksOf(ids: string[]): Promise<Link[]>;
	/** Oldest first. */
	taskIds(items: string[]): Promise<Record<string, string[]>>;
	messageTasks(ids: string[]): Promise<Map<string, string>>;
	messagesOf(itemId: string, taskId?: string): Promise<Message[]>;
	messageVotes(itemId: string): Promise<Map<string, MessageVotes>>;
	voteMessage(messageId: string, enabled: boolean): Promise<MessageVotes>;
	/** Most recent first. */
	historyOf(itemId: string): Promise<Revision[]>;
	/** Most recent first. */
	recentChanges(limit: number): Promise<Revision[]>;
	/** When each page last changed. Pages left alone for a long time may be missing. */
	lastChanges(): Promise<Map<string, string>>;
	/** What others did around the pages of the signed-in person, most recent first. */
	news(limit: number): Promise<Revision[]>;
	/** How many of these they have not read yet. */
	unreadNews(): Promise<number>;
	markNewsRead(): Promise<void>;
	/** Visible spaces, including empty ones the visitor can delete, busiest first. */
	spaces(ids?: string[]): Promise<Space[]>;
	/** Finds a space from its address in any language. */
	findSpace(slug: string): Promise<Space | null>;
	deleteSpace(spaceId: string): Promise<void>;
	/** The sentence under the name, in both languages. */
	describeSpace(spaceId: string, summaries: Record<Lang, string>): Promise<void>;
	/** The accounts that joined, and whether they help to run the community. */
	membersOf(spaceId: string): Promise<{ id: string; admin: boolean }[]>;
	nameSpaceAdmin(spaceId: string, member: string, named: boolean): Promise<void>;
	/** Takes a page out of a community. The page stays online. */
	leaveOut(spaceId: string, itemId: string): Promise<void>;
	/** The drawing behind the title of a group build. */
	backdrops: {
		version(build: string): Promise<string | null>;
		get(build: string, version: string): Promise<string | null>;
		/** Left out in the demo, which keeps no file. */
		save?(build: string, previous: string | null, svg: string | null): Promise<void>;
	};
	profiles(ids: string[]): Promise<Map<string, Profile>>;
	/** The spaces that an account joined, oldest first. */
	spacesOf(profileId: string): Promise<string[]>;
	/** Oldest first. The people who look after the page are left out. */
	usesOf(itemId: string): Promise<Use[]>;
	/** The domain of the signed-in person's confirmed email, or null for a shared mailbox. */
	myDomain(): Promise<string | null>;
	/** Drawings reserved by other people. */
	takenDrawings(): Promise<Set<number>>;
	/** Only the signed-in account. The demo has no real accounts. */
	deleteAccount?(): Promise<void>;
	/** Where the photo of someone is, for this site to bring it. Once they pick a drawing, only they still see it. */
	photoOf(profileId: string): Promise<{ address: string; isShown: boolean } | null>;
	/** What the signed-in person looks after. Empty without an account. */
	maintainedItems(): Promise<ItemCard[]>;
	/** Messages the signed-in person already reported. */
	reportedMessages(): Promise<Set<string>>;

	publish(submission: Submission, image?: ArrayBuffer): Promise<ItemCard>;
	/** The demo keeps only text. */
	images?: {
		version(item: string): Promise<string | null>;
		get(item: string, version: string): Promise<ArrayBuffer | null>;
		save(item: string, previous: string | null, image: ArrayBuffer | null): Promise<void>;
	};
	editText(itemId: string, lang: Lang, fields: Partial<ItemFields>): Promise<ItemCard>;
	/** Changes what a project offers, the external address and the licence together. Only for its maintainers. */
	editAddress(itemId: string, address: {
		url: string | null; license: string | null; offers?: ResourceType[];
	}): Promise<void>;
	/** Ticks one line of "left to do", in every language. The label is the one shown to the person. */
	checkTask(itemId: string, task: Task): Promise<void>;
	/** Everything a person says about themselves, in one go. */
	saveProfile(lang: Lang, profile: ProfileFields): Promise<ItemCard>;
	/** Shows a photo they sent, already made small. Null brings back the photo of their account. */
	setPhoto(photo: ArrayBuffer | null): Promise<void>;
	/** Deletes a page with its discussion, its links and its history. */
	deleteItem(itemId: string): Promise<void>;
	/** Replaces the spaces of an item, from names written in `lang`. */
	setSpaces(itemId: string, names: string[], lang: WritingLang): Promise<void>;
	addLink(link: NewLink): Promise<void>;
	/**
	 * Takes back a link, for who added it or who looks after the page it starts from. The
	 * team of a request, or of its group build, also takes out a solution or a section.
	 * The verb is the one they saw: a need confirmed as used meanwhile stays.
	 */
	removeLink(linkId: string, verb: string): Promise<void>;
	/** Turns "needs" into "uses", once the missing piece is built. */
	confirmUse(projectId: string, itemId: string): Promise<void>;
	/** Gives a missing piece its address. It then stops being missing. */
	markBuilt(
		itemId: string,
		built: { url: string; type: ResourceType | "project"; license: string | null },
	): Promise<void>;
	/** Closes a page or opens it again. */
	moveStage(itemId: string, move: { to: Move; outcome?: Outcome; url?: string }): Promise<void>;
	/** Takes care of an item nobody looks after yet. */
	claim(itemId: string): Promise<void>;
	/** Joins or leaves a space. */
	join(spaceId: string, joined: boolean): Promise<void>;
	/** Says that one uses an item, with a review or before writing it. `domain` is the one they agreed to show. */
	declareUse(itemId: string, use: { lang: WritingLang; text: string; domain: string | null }): Promise<void>;
	/** Takes the use back, with its review. */
	withdrawUse(itemId: string): Promise<void>;
	/** Returns the id of the new message. */
	addMessage(itemId: string, message: { lang: WritingLang; text: string; parentId?: string; taskId?: string }): Promise<string>;
	/** Deletes a message of the signed-in person, or any message for a superadmin. */
	deleteMessage(messageId: string): Promise<void>;
	editMessage(messageId: string, text: string, lang?: WritingLang): Promise<void>;
	unreadBySender(): Promise<Record<string, number>>;
	markMessagesRead(ids: string[]): Promise<boolean>;
	conversations(): Promise<{ partner: string; at: string }[]>;
	privateMessages(partner: string, offset: number, limit: number): Promise<DirectMessage[]>;
	sendPrivate(partner: string, lang: WritingLang, text: string): Promise<void>;
	editPrivate(partner: string, id: string, text: string, lang?: WritingLang): Promise<void>;
	deletePrivate(partner: string, id: string): Promise<void>;
	report(messageId: string, reason: string): Promise<void>;
}
