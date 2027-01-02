import { isWriteIn, otherKey } from "../domain/expert-logic";
import { PROFILES, DEMO_ACCOUNTS } from "~/content/demo/data";
import { DomainError } from "../domain/errors";
import { invitees, initialSettings, nobody, socialProof, type Experts, type ExpertPage, type Opinion, type Settings } from "../domain/experts";
import type { DemoState } from "../session/demo-state";
import type { Session } from "../session/session";

export function demoExpert(state:DemoState,person:string) {
	return state.expertNotices?.some(n=>n.by===person && !state.removed?.includes(n.build) &&
		state.experts?.[n.build]?.opinions.some(o=>o.id===n.entry && o.state==="published"));
}

export function demoExperts(session: Session, rights: (build: string) => Promise<{ manager: boolean; member: boolean; closed: boolean }>): Experts {
	const get = (id: string) => session.demo.experts?.[id] ?? { settings: initialSettings, opinions: [] };
	const save = (id: string, settings: Settings, opinions: Opinion[]) =>
		session.setDemo({ ...session.demo, experts: { ...session.demo.experts, [id]: { settings, opinions } } });
	const identity = () => {
		const user = session.demo.user;
		return user ? { work:[user+"@example.org"],email: user + "@example.org", github: user, x: user } : nobody;
	};
	const invited = (settings: Settings, user = session.demo.user) => !!user && invitees(settings).some(({ network, identifier }) =>
		identifier === (network === "email" ? user + "@example.org" : user));

	return {
		async code(){ throw new DomainError("expert.sender_off"); },
		async receive() { /* The demo has a fixed set of accounts. */ },
		async news() {
			const news = [];
			for (const notice of session.demo.expertNotices ?? []) {
				const opinion = get(notice.build).opinions.find(o => o.id === notice.entry);
				if (!opinion || opinion.state === "rejected" || notice.by === session.demo.user) continue;
				if ((await rights(notice.build)).manager) news.push({ build:notice.build, entry:notice.entry,
					stamp:new Date(notice.at * 1000).toISOString(), author_name:opinion.name, pending:opinion.state === "pending" });
			}
			return news;
		},
		async changeExpertise(person,field,remove) {
			if (session.demo.user!=="emile" || (!remove && !demoExpert(session.demo,person)))
				throw new DomainError("error.edit.not_yours");
			const fields = session.demo.expertFields?.[person] ?? [];
			if (!remove && (fields.length>=12 || fields.some(f=>f.fr.toLowerCase()===field.fr.toLowerCase() || f.en.toLowerCase()===field.en.toLowerCase())))
				throw new DomainError("expert.field_error");
			const updated = remove ? fields.filter(f=>f.fr!==field.fr || f.en!==field.en) : [...fields,field];
			await session.setDemo({...session.demo,expertFields:{...session.demo.expertFields,[person]:updated}});
		},
		async directory() {
			if (session.demo.user !== "emile") throw new DomainError("error.edit.not_yours");
			return PROFILES.map(p => ({ id: p.id, name: p.name, page: p.itemId, email: p.id + "@example.org", verified: true, fields: session.demo.expertFields?.[p.id] ?? [] }));
		},
		async photo() { return null; },
		async read(build, mode) {
			const { manager, member, closed } = await rights(build);
			const { settings, opinions } = get(build);
			const manage = mode === "manage";
			if (manage && !manager) throw new DomainError("error.edit.not_yours");
			const totals: ExpertPage["totals"] = [];
			const published = opinions.filter(o => o.state === "published");
			const visible = published.map(({ email: _private,linkedin:_name, ...opinion }) => {
				const questions: Opinion["questions"] = [];
				const answers: Opinion["answers"] = {};
				for (const q of opinion.questions) {
					const current = settings.questions.find(candidate => candidate.id === q.id);
					if (!current || ((q.team || current.team) && !member)) continue;
					const values = opinion.answers[q.id];
					if (!values) continue;
					if (q.show && current.show) {
						questions.push({ ...q, card: current.card });
						answers[q.id] = values;
					}
					if (q.stats && current.stats && !!q.other === !!current.other && q.type === current.type && JSON.stringify(q.rows) === JSON.stringify(current.rows)
						&& JSON.stringify(q.options) === JSON.stringify(current.options) && (manage || (mode === "stats" && settings.publish))) {
						const bins = q.other ? [...new Set(values.map(v=>isWriteIn(q,v) ? otherKey : v))] : values;
						bins.forEach((value, index) => {
							const row = q.type === "multiple" ? 0 : index;
							const found = totals.find(t => t.id === q.id && t.row === row && t.value === value);
							if (found) found.count++;
							else totals.push({ id: q.id, row, value, count: 1 });
						});
					}
				}
				return { ...opinion, answers, questions };
			});
			const questions = mode==="write" && (settings.open || invited(settings)) ? settings.questions :
				settings.questions.filter(q=>member || !q.team).map(({ rules:_rules,any:_any,...q })=>q);
			return { settings: manage ? settings : { ...settings, questions, targets: nobody },
				allowed: !closed && (settings.open || invited(settings)), identity: mode === "write" ? identity() : nobody,
				opinions: manage ? opinions.filter(o => o.state !== "rejected") : mode === "public" ? visible : [], totals };
		},
		async save(build, config, invite) {
			if (!(await rights(build)).manager) throw new DomainError("error.edit.not_yours");
			const { opinions, settings } = get(build);
			if (settings.version !== config.version) throw new DomainError("expert.changed");
			const by = session.demo.user;
			const direct = [...(session.demo.direct ?? [])];
			if (invite && by) for (const recipient of DEMO_ACCOUNTS) {
				if (recipient === by || !invited(config, recipient) || invited(settings, recipient)) continue;
				direct.push({ by, recipient, id:crypto.randomUUID(), at:Math.floor(Date.now()/1000),
					text:invite.message, lang:invite.language, edited:false });
			}
			await session.setDemo({ ...session.demo, direct, experts: { ...session.demo.experts,
				[build]: { settings:{...config, version:crypto.randomUUID()}, opinions },
			} });
		},
		async submit(build, entry) {
			const { settings, opinions } = get(build);
			if (!session.demo.user || (await rights(build)).closed || !(settings.open || invited(settings))) throw new DomainError("expert.restricted");
			if (entry.version !== settings.version) throw new DomainError("expert.changed");
			if (entry.via || settings.checks==="linkedin" || ((settings.checks==="work" || settings.checks==="either") && !entry.organization)
				|| entry.organization && entry.email!==identity().email) throw new DomainError("expert.verify_error");
			const verified = !!entry.email || entry.proof === socialProof(identity(), "github") || entry.proof === socialProof(identity(), "x");
			const state = !invited(settings) || entry.organization ? "pending" : "published";
			const questions = settings.questions.map(({ rules:_rules,any:_any,...q })=>({...q,reply:entry.replies?.[q.id]}));
			const item: Opinion = { ...entry, accountVerified:true, id: crypto.randomUUID(), photo: false, questions, verified, state };
			await session.setDemo({ ...session.demo, experts: { ...session.demo.experts,
				[build]: { settings, opinions:[item,...opinions] } },
				expertNotices:[{ build, entry:item.id, by:session.demo.user, at:Math.floor(Date.now()/1000) }, ...(session.demo.expertNotices ?? [])],
			});
			return state;
		},
		async review(build, id, state, affiliation) {
			const { opinions, settings } = get(build);
			const opinion = opinions.find(o => o.id === id);
			if (!(await rights(build)).manager || !opinion) throw new DomainError("error.edit.not_yours");
			if (opinion.state === "rejected" || opinion.state === state) throw new DomainError("expert.changed");
			if (state === "published" && opinion.organization && !affiliation) throw new DomainError("expert.affiliation_error");
			await save(build, settings, opinions.map(o => o.id === id ? { ...o, state } : o));
		},
	};
}
