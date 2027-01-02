import { DEMO_ACCOUNTS, PROFILES } from "~/content/demo/data";
import { DEMO_PROMPTS, DEMO_RATINGS } from "~/content/demo/prompts";
import { DomainError } from "../domain/errors";
import { type PromptPage, type Rating, type Ratings, tally } from "../domain/ratings";
import type { Lang } from "../domain/types";
import type { Session } from "../session/session";
import { demoTranslator } from "../translator/demo";

const now = () => Math.floor(Date.now() / 1000);
const iso = (at: number) => new Date(at * 1000).toISOString();
const other = (lang: string): Lang => (lang === "fr" ? "en" : "fr");

/** Prompts, notes and the waiting list, in the cookie of the visitor. Nobody has Pro in the demo. */
export function demoRatings(session: Session, page: (item: string) => Promise<{ manager: boolean; team: boolean; project: boolean }>): Ratings {
	const state = () => session.demo;
	const me = () => {
		const { user } = state();
		if (!user) throw new DomainError("error.signed_out");
		return user;
	};
	const ratingsOn = async (on: string): Promise<Rating[]> => {
		const gone = state().undone ?? [];
		const rows = [...DEMO_RATINGS, ...(state().ratings ?? [])].filter((one) => one.on === on && !gone.includes(one.id));
		return Promise.all(rows.map(async ({ id, by, stars, body, lang, at, edited }) => {
			const translated = body ? await demoTranslator.translate(body, lang, other(lang)) : null;
			return {
				id, by, stars, body, lang, translated: translated && { to: other(lang), body: translated.text },
				expert: false, shown: false, at: iso(at), edited: !!edited, mine: by === state().user,
			};
		}));
	};
	const pages = async (): Promise<PromptPage[]> => {
		const gone = state().removed ?? [];
		const rows = [...DEMO_PROMPTS, ...(state().prompts ?? [])].filter(({ id }) => !gone.includes(id));
		return Promise.all(rows.map(async ({ id, by, audience, lang, title, body, tags, at, edited }) => {
			const ratings = await ratingsOn(id);
			const translated = await demoTranslator.translate(title, lang, other(lang));
			return {
				id, by, audience, lang, title, body, excerpt: body.slice(0, 240), tags, at: iso(at), edited: !!edited, sharesFiles: false, files: [], ratings,
				translated: translated && { to: other(lang), title: translated.text },
				mine: by === state().user, count: ratings.length, average: tally(ratings).average,
			};
		}));
	};
	return {
		async prompts({ topics, own } = {}) {
			return (await pages()).filter((one) => (own ? one.mine : one.audience === "everyone") && (!topics || one.tags.some((tag) => topics.includes(tag))))
				.toSorted((a, b) => b.at.localeCompare(a.at));
		},
		async prompt(id) {
			return (await pages()).find((one) => one.id === id && (one.audience === "everyone" || one.mine)) ?? null;
		},
		async savePrompt({ audience, lang, title, body, tags }, id) {
			const by = me();
			const prompts = state().prompts ?? [];
			const former = prompts.find((one) => one.id === id && one.by === by);
			if (id && !former) throw new DomainError("error.edit.not_yours");
			const prompt = { id: id ?? crypto.randomUUID(), by, at: former?.at ?? now(), audience, lang, title, body, tags, ...(id && { edited: true }) };
			const pro = audience === "experts" && !state().pro?.[by] ? { ...state().pro, [by]: { expertise: "", projects: [], at: now() } } : state().pro;
			await session.setDemo({ ...state(), pro, prompts: [...prompts.filter((one) => one !== former), prompt] });
			return prompt.id;
		},
		async deletePrompt(id) {
			const found = await this.prompt(id);
			if (!found || (!found.mine && me() !== "emile")) throw new DomainError("error.edit.not_yours");
			await session.setDemo({ ...state(), prompts: state().prompts?.filter((one) => one.id !== id), removed: [...(state().removed ?? []), id] });
		},
		async of(item) {
			return { open: !!state().reviewCalls?.includes(item), asksExpert: false, ratings: await ratingsOn(item) };
		},
		async projects() {
			return Promise.all((state().reviewCalls ?? []).toReversed().map(async (id) => {
				const ratings = await ratingsOn(id);
				return { id, count: ratings.length, average: tally(ratings).average };
			}));
		},
		async call(item, wanted) {
			const { manager, team, project } = await page(item);
			if (!(team || (!wanted && manager)) || !project) throw new DomainError("error.edit.not_yours");
			const calls = (state().reviewCalls ?? []).filter((id) => id !== item);
			await session.setDemo({ ...state(), reviewCalls: wanted ? [...calls, item] : calls });
		},
		async rate(target, { stars, body, lang }) {
			const by = me();
			if (stars === null && !body) throw new DomainError("error.rating.empty");
			const on = "prompt" in target ? target.prompt : target.work;
			if ("prompt" in target) {
				const found = await this.prompt(on);
				if (!found) throw new DomainError("error.item.unknown");
				if (found.mine) throw new DomainError("error.rating.own");
			} else {
				if (!state().reviewCalls?.includes(on)) throw new DomainError("error.rating.closed");
				if ((await page(on)).team) throw new DomainError("error.rating.own");
			}
			const ratings = state().ratings ?? [];
			const former = ratings.find((one) => one.on === on && one.by === by);
			const entry = { id: former?.id ?? crypto.randomUUID(), on, by, at: former?.at ?? now(), stars, body, lang, ...(former && { edited: true }) };
			await session.setDemo({ ...state(), ratings: [...ratings.filter((one) => one !== former), entry] });
		},
		async remove(rating) {
			const found = [...DEMO_RATINGS, ...(state().ratings ?? [])].find(({ id }) => id === rating);
			if (!found || (found.by !== me() && me() !== "emile")) throw new DomainError("error.edit.not_yours");
			await session.setDemo({ ...state(), ratings: state().ratings?.filter(({ id }) => id !== rating), undone: [...(state().undone ?? []), rating] });
		},
		async share() {
			throw new DomainError("error.edit.not_yours");
		},
		async news() {
			const { user } = state();
			if (!user) return [];
			const mine = (await pages()).filter((one) => one.mine);
			const given = state().ratings ?? [];
			const notices = await Promise.all(given.filter(({ by }) => by !== user).map(async (one) => {
				const prompt = mine.find(({ id }) => id === one.on);
				const work = !prompt && state().reviewCalls?.includes(one.on) && (await page(one.on)).team;
				const name = PROFILES.find(({ id }) => id === one.by)?.name ?? "";
				return prompt || work ? [{ id: one.id, by_name: name, stamp: iso(one.at), prompt: prompt?.id ?? null, title: prompt?.title ?? "", work: work ? one.on : null }] : [];
			}));
			return notices.flat().toReversed();
		},
		pro: {
			async mine() {
				const { user } = state();
				const found = user && state().pro?.[user];
				return found ? { expertise: found.expertise, projects: found.projects } : null;
			},
			async join(answers) {
				const by = me();
				const former = state().pro?.[by];
				await session.setDemo({ ...state(), pro: { ...state().pro, [by]: { expertise: "", projects: [], at: now(), ...former, ...answers } } });
			},
			async leave() {
				const { [me()]: _left, ...others } = state().pro ?? {};
				await session.setDemo({ ...state(), pro: others });
			},
			async waitlist() {
				if (state().user !== "emile") throw new DomainError("error.edit.not_yours");
				return DEMO_ACCOUNTS.flatMap((id) => {
					const found = state().pro?.[id];
					if (!found) return [];
					const { name, itemId } = PROFILES.find((one) => one.id === id)!;
					return [{
						id, name, page: itemId, email: `${id}@example.org`, expertise: found.expertise, projects: found.projects, at: iso(found.at),
						prompts: (state().prompts ?? []).filter((one) => one.by === id && one.audience === "experts").length,
					}];
				});
			},
		},
	};
}
