import { mayEdit } from "../domain/edits";
import { needsMaintainer, suggestVerbs, type VerbChoice } from "../domain/links";
import { type Item, type ItemCard, type Lang, type Link, type Profile, type Verb, VERBS } from "../domain/types";
import { fold } from "../domain/text";
import { parsePastedUrl } from "../domain/urls";
import { type MessageKey, verbBefore } from "../i18n/messages";
import { itemSlug, langFromPath } from "../i18n/paths";
import type { Repository } from "../repository/types";
import { type ItemRef, itemRef } from "./present";

/** "Racines" + "uses" + these items: one sentence about the page's item. */
export interface LinkSentence {
	verb: MessageKey;
	others: ItemRef[];
}

/** Groups the links of an item by verb, seen from this item's side. */
export function linkSentences(
	lang: Lang, item: Item, links: Link[], items: Map<string, ItemCard>,
): LinkSentence[] {
	const sentences: LinkSentence[] = [];
	const add = (verb: Verb, direction: "out" | "in", ids: string[]) => {
		const others = [...new Set(ids)].flatMap((id) => {
			const other = items.get(id);
			return other ? [itemRef(lang, other)] : [];
		});
		if (others.length > 0) sentences.push({ verb: `verb.${verb}.${direction}`, others });
	};
	for (const verb of VERBS) {
		const same = links.filter((link) => link.verb === verb);
		add(verb, "out", same.filter((link) => link.from === item.id).map((link) => link.to));
		add(verb, "in", same.filter((link) => link.to === item.id).map((link) => link.from));
	}
	return sentences;
}

export interface LinkProposal {
	ref: ItemRef;
	/** "out:uses", "in:needs"…, the likeliest first. */
	choices: string[];
}

export function parseChoice(value: unknown): VerbChoice | null {
	const [direction, verb] = typeof value === "string" ? value.split(":") : [];
	const known = VERBS.find((name) => name === verb);
	return known && (direction === "out" || direction === "in") ? { direction, verb: known } : null;
}

/** An item of this site from its pasted address, whatever the page or language. */
async function findPasted(repository: Repository, origin: string, text: string): Promise<ItemCard | null> {
	const url = /^https?:\/\//.test(text) && URL.canParse(text) ? new URL(text) : null;
	const lang = url && url.origin === origin ? langFromPath(url.pathname) : null;
	const slug = url?.pathname.split("/")[2];
	if (!lang || !slug) return null;
	let decoded: string;
	try {
		decoded = decodeURIComponent(slug);
	} catch {
		return null;
	}
	let found = await repository.findItem(lang, itemSlug(lang, decoded));
	if (found && "movedTo" in found) found = await repository.findItem(lang, found.movedTo);
	return found && "item" in found ? found.item : null;
}

/** What could be linked to `here`, from a typed name or a pasted address. */
export async function linkProposals(
	repository: Repository,
	{ lang, here, text, origin, links, maintained, user, autocomplete }: {
		lang: Lang; here: Item; text: string; origin: string; links: Link[]; maintained: Set<string>; user: Profile; autocomplete?: boolean;
	},
): Promise<LinkProposal[]> {
	const pasted = await findPasted(repository, origin, text);
	const isAddress = parsePastedUrl(text) !== null;
	const found = pasted ? [pasted] : await repository.searchItems(text, autocomplete);
	const nearby = [...links, ...(await repository.linksOf(found.map((other) => other.id)))];
	const proposals = found
		.filter((other) => other.id !== here.id)
		.map((other): LinkProposal => {
			const choices = suggestVerbs(here, other).filter(({ verb, direction }) => {
				const [from, to] = direction === "out" ? [here, other] : [other, here];
				const exists = links.some((link) => link.verb === verb && link.from === from.id && link.to === to.id);
				const mine = maintained.has(from.id);
				// Someone who looks after nothing here may still offer to do it.
				if (verb === "maintained_by") {
					const isFree = from.type !== "standard" && mayEdit(from, nearby, user) && to.id === user.itemId;
					return !exists && !mine && isFree;
				}
				return !exists && (mine || (!needsMaintainer(verb) && mayEdit(from, nearby, user)));
			});
			return {
				ref: itemRef(lang, other), choices: choices.map(({ verb, direction }) => `${direction}:${verb}`),
			};
		});
	if (autocomplete && !isAddress) {
		const term = fold(text);
		const rank = ({ choices, ref }: LinkProposal) => {
			const title = fold(ref.title);
			return (choices.length ? 0 : 3) + (title === term ? 0 : title.startsWith(term) ? 1 : 2);
		};
		proposals.sort((a, b) => rank(a) - rank(b));
	}
	return proposals.slice(0, isAddress ? 1 : 5);
}

/** The links added by this person or made from a page they look after. */
export function removableLinks(
	lang: Lang, item: Item, links: Link[], items: Map<string, ItemCard>, user: Profile, maintained: Item[],
) {
	return links.flatMap((link) => {
		const [from, to] = [link.from, link.to].map((id) => (id === item.id ? item : items.get(id)));
		const isTheirs = link.by === user.id || maintained.some((one) => one.id === link.from);
		if (!from || !to || !isTheirs || link.verb === "maintained_by") return [];
		const [start, end] = [itemRef(lang, from).title, itemRef(lang, to).title];
		return [{ id: `${link.verb}:${link.id}`, sentence: `${start} ${verbBefore(lang, `verb.${link.verb}.out`, end)}${end}` }];
	});
}
