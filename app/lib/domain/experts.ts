import { z } from "zod";
import { formats, hiddenChoices, isShown, isWriteIn, otherKey, readRules, ruleSchema, validateLogic, validText } from "./expert-logic";
import { LANGS, type Expertise } from "./types";
import { NETWORKS, teamChange } from "./team";
import { DomainError } from "./errors";
import { completeUrl, parseHttpsUrl } from "./urls";

export const kinds = ["text", "single", "multiple", "rank", "matrix", "stars", "scale"] as const;
const translatedText = z.object({ to:z.enum(LANGS), text:z.string() });
const translatedQuestion = z.object({
	to:z.enum(LANGS), label:z.string(), hint:z.string(), options:z.array(z.string()), rows:z.array(z.string()),
});
const translatedValues = z.object({ to:z.enum(LANGS), values:z.array(z.string()) });
export const question = z.object({
	hint:z.string().max(500).optional(), format:z.enum(formats).optional(),
	other:z.boolean().optional(), min:z.number().int().min(1).max(25).optional(), max:z.number().int().min(1).max(25).optional(),
	rules:z.array(ruleSchema).max(26).optional(), any:z.boolean().optional(),
	translated:translatedQuestion.optional(), reply:translatedValues.optional(),
	id: z.uuid(), label: z.string().max(300), type: z.enum(kinds),
	options: z.array(z.string().trim().min(1).max(120)).max(20),
	rows: z.array(z.string().trim().min(1).max(120)).max(20),
	required: z.boolean(), show: z.boolean(), card: z.boolean(), team: z.boolean(), stats: z.boolean(),
});
export type Question = z.infer<typeof question>;
export const firstId = "00000000-0000-4000-8000-000000000001";
export const initialQuestion: Question = {
	id: firstId, type: "text", label: "", options: [], rows: [],
	required: true, card: true, show: true, team: false, stats: false,
};
const identities = z.object({ github: z.string(), x: z.string(), email: z.string() });
export const nobody = { github: "", x: "", email: "" };
const invitee = z.object({
	network: z.enum(NETWORKS), identifier: z.string().max(254),
});
export type Invitee = z.infer<typeof invitee>;
export const expertNotice = z.object({
	build: z.string(), entry: z.string(), author_name: z.string(), stamp: z.string(), pending: z.boolean(),
});
export const standardProofs = ["email","github","x"] as const;
export const proofIcons = ["hat","at","certificate","shield","badge","check","email","github","x","linkedin","building","book","link","globe","briefcase"] as const;
export const policies = ["any","work","linkedin","either"] as const;
const evidence = z.union([z.object({kind:z.enum(standardProofs)}),
	z.object({kind:z.literal("custom"),icon:z.enum(proofIcons),text:z.string().max(300),translated:translatedText.optional()})]);
export type Evidence = z.infer<typeof evidence>;
export const settings = z.object({
	checks:z.enum(policies).optional(),proofs:z.array(evidence).max(16).optional(),
	language:z.enum(LANGS).optional(), translatedCriteria:translatedText.optional(),
	version: z.uuid(), open: z.boolean(), targets: identities.extend({ people: z.array(invitee).max(50).optional() }), criteria: z.string().max(1500),
	publish: z.boolean(), questions: z.array(question).min(1).max(24),
});
export type Settings = z.infer<typeof settings>;
export const initialSettings: Settings = {
	version: firstId, open: true, targets: nobody, criteria: "", publish: false, questions: [initialQuestion],
};
export const answerSchema = z.record(z.uuid(), z.array(z.string()));
export type Answers = z.infer<typeof answerSchema>;
export const opinion = z.object({
	accountVerified: z.boolean().optional(), linkedin:z.string().nullish(),
	id: z.uuid(), name: z.string(), organization: z.string(), proof: z.string(), verified: z.boolean(),
	email: z.string().optional(), photo: z.boolean(), state: z.enum(["pending", "published", "rejected"]),
	questions: z.array(question), answers: answerSchema,
});
export type Opinion = z.infer<typeof opinion>;
export const expertPage = z.object({
	settings: settings.extend({ questions: z.array(question) }), allowed: z.boolean(), identity: identities.extend({ work:z.array(z.string()).optional(),sender:z.boolean().optional(),linkedin:z.string().nullish() }), opinions: z.array(opinion),
	totals: z.array(z.object({ id: z.uuid(), row: z.number(), value: z.string(), count: z.number() })),
});
export type ExpertPage = z.infer<typeof expertPage>;
export type Submission = {
	via?:"linkedin";
	replies?:Record<string,z.infer<typeof translatedValues>>;
	version: string; name: string; organization: string; proof: string; email: string; answers: Answers;
};
export const expertise = z.object({fr:z.string().min(1).max(60),en:z.string().min(1).max(60)});
export const directory = z.array(z.object({
	fields: z.array(expertise).default([]),
	id: z.string(), page: z.string().nullable(), name: z.string(), email: z.string().nullable(), verified: z.boolean(),
}));
export interface Experts {
	code(address:string,code:string|null,locale:string):Promise<"verified"|"sent"|"invalid">;
	read(build: string, mode: "public" | "manage" | "write" | "stats"): Promise<ExpertPage>;
	save(build: string, config: Settings, invite?: { language: "fr" | "en"; message: string }): Promise<void>;
	news(): Promise<z.infer<typeof expertNotice>[]>;
	receive(): Promise<void>;
	submit(build: string, entry: Submission, photo?: ArrayBuffer): Promise<string>;
	review(build: string, entry: string, decision: "published" | "rejected", affiliation: boolean): Promise<void>;
	photo(id: string): Promise<ArrayBuffer | null>;
	changeExpertise(person:string, field:Expertise, remove:boolean): Promise<void>;
	directory(): Promise<z.infer<typeof directory>>;
}

/** Older questionnaires had one field per network. */
export function invitees(config: Settings): Invitee[] {
	const { targets } = config;
	return [...(targets.people ?? []), ...(["github","email","x"] as const).flatMap(network =>
		targets[network] ? [{ network, identifier: targets[network] }] : [])];
}

export function rowNames(q: Question) {
	if (q.type === "stars" && !q.rows.length) return [""];
	if (q.type === "matrix" || q.type === "stars") return q.rows;
	if (q.type === "rank") return q.options;
	return [];
}
export function choices(q: Question) {
	if (q.type === "scale") return Array.from({ length: 11 }, (_, i) => String(i));
	if (q.type === "stars" || q.type === "rank") return Array.from({ length: q.type === "stars" ? 5 : q.options.length }, (_, i) => String(i + 1));
	return q.options;
}

const lines = (text: string) => text.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
export function parseSettings(form: FormData, draft = false, survey=false): Settings {
	const text = (field: string) => String(form.get(field) ?? "").trim();
	const networks = form.getAll("network");
	const people = form.getAll("identifier").flatMap((input, i): Invitee[] => {
		const identifier = String(input).trim();
		const network = z.enum(NETWORKS).safeParse(networks[i]).data;
		if (!network) throw new DomainError("expert.invite_error");
		if (draft) return [{ network, identifier }];
		if (!identifier) return [];
		const fields = new FormData();
		fields.set("operation", "contributor");
		fields.set("identifier", identifier);
		fields.set("network", network);
		const parsed = teamChange(fields);
		if (parsed.member !== null) throw new DomainError("expert.invite_error");
		return [{ network: parsed.network, identifier: parsed.identifier }];
	});
	const open = text("access") === "open";
	if (!survey && !draft && !open && !people.length) throw new DomainError("expert.invite_error");
	const proofs:Evidence[]=standardProofs.filter(k=>form.has("proof-"+k)).map(kind=>({kind}));
	for (const [i,input] of form.getAll("proof-text").entries()) {
		const value=String(input).trim();
		if (!draft && !value) throw new DomainError("expert.proof_error");
		proofs.push({kind:"custom",icon:z.enum(proofIcons).safeParse(text("icon"+i)).data ?? "hat",text:value});
	}
	const result = settings.safeParse({
		...(!survey && form.has("checks") && {checks:text("checks"),proofs}),
		language: z.enum(LANGS).safeParse(text("language")).data,
		version: text("version"), open, targets: { ...nobody, people }, criteria: text("criteria"), publish: form.has("publish"),
		questions: form.getAll("question").map((value, i) => {
			const type = text("kind" + i);
			const label = text("label" + i);
			const options = ["text", "stars"].includes(type) ? [] : lines(text("options" + i));
			const rows = ["matrix", "stars"].includes(type) ? lines(text("rows" + i)) : [];
			const show = form.has("show" + i);
			const other = ["single","multiple"].includes(type) && form.has("other"+i);
			const bound = (name:string) => type === "multiple" && text(name+i) ? Number(text(name+i)) : undefined;
			return { id: value, label, type, options, rows, hint:text("hint"+i) || undefined,
				format:type === "text" && text("format"+i) !== "long" ? text("format"+i) || undefined : undefined,
				other:other || undefined, min:bound("min"), max:bound("max"),
				rules:readRules(form,i), any:text("join"+i) === "any" || undefined, required: form.has("required" + i),
				show, card: show && form.has("card" + i), team: form.has("team" + i), stats: type !== "text" && form.has("stats" + i) };
		}),
	});
	if (!result.success || new Set(result.data.questions.map(q => q.id)).size !== result.data.questions.length)
		throw new DomainError("expert.question_error");
	if (draft) return result.data;
	validateLogic(result.data.questions,choices);
	for (const q of result.data.questions) {
		if ((!q.label && (survey || q.id !== firstId)) || (q.type !== "text" && q.type !== "stars" && q.options.length < (q.other ? 1 : 2))
			|| (q.type === "scale" && q.options.length !== 2) || (q.type === "matrix" && !q.rows.length)
			|| new Set(q.options).size !== q.options.length || new Set(q.rows).size !== q.rows.length)
			throw new DomainError("expert.question_error");
	}
	return result.data;
}

/** Store rank, matrix and rating values in the order of the items. */
export function readAnswers(form: FormData, questions: Question[]): Answers {
	const result: Answers = {};
	const visible = new Set<string>();
	for (const q of questions) {
		if (!isShown(q,result,visible)) continue;
		visible.add(q.id);
		const unavailable = hiddenChoices(q,result,visible);
		const rows = rowNames(q);
		const values = rows.length ? rows.map((_, index) => String(form.get(q.id + "." + index) ?? ""))
			: form.getAll(q.id).map(v => String(v).trim()).filter(v=>!unavailable.has(v));
		if (q.other && values.includes(otherKey)) {
			const custom = lines(String(form.get(q.id+".other") ?? ""));
			values.splice(values.indexOf(otherKey),1,...(custom.length ? custom : [""]).map(v=>otherKey+v));
		}
		if (values.some(Boolean)) result[q.id] = values;
	}
	return result;
}

export function validateAnswers(questions: Question[], answers: Answers) {
	const visible = new Set<string>();
	for (const q of questions) {
		if (!isShown(q,answers,visible)) continue;
		visible.add(q.id);
		const values = answers[q.id];
		if (!values && !q.required) continue;
		const unique = new Set(values);
		const unavailable = hiddenChoices(q,answers,visible);
		const extra = values?.filter(v=>isWriteIn(q,v)).map(v=>v.slice(otherKey.length).trim().toLowerCase()) ?? [];
		if (extra.length > 5 || new Set(extra).size !== extra.length ||
			extra.some(v=> !v || v.length > 160 || q.options.some(o=>o.toLowerCase()===v)))
			throw new DomainError("expert.other_error");
		if (!values?.length || values.length < (q.min ?? 1) || values.length > (q.max ?? 25) || (q.type !== "multiple" && values.length !== (rowNames(q).length || 1))
			|| (["multiple","rank"].includes(q.type) && unique.size !== values.length)
			|| values.some(v => !v.trim() || unavailable.has(v) || (q.type === "text" ? !validText(q,v) : !isWriteIn(q,v) && !choices(q).includes(v))))
			throw new DomainError("expert.answer_error");
	}
	if (!Object.keys(answers).length || Object.keys(answers).some(id=>!visible.has(id))) throw new DomainError("expert.answer_error");
}

export function socialProof(identity: Settings["targets"], provider: "github" | "x") {
	return identity[provider] ? "https://" + (provider === "github" ? "github.com/" : "x.com/") + identity[provider] : "";
}

export function submission(form: FormData, page: ExpertPage, answers: Answers): Submission {
	const text = (field: string) => String(form.get(field) ?? "").trim();
	const version = text("version");
	if (version !== page.settings.version) throw new DomainError("expert.changed");
	const name = text("name");
	const policy=page.settings.checks ?? "any";
	if (!name || name.length>80) throw new DomainError("expert.identity_error");
	if (text("identity")==="linkedin") {
		if (!["linkedin","either"].includes(policy) || !page.identity.linkedin) throw new DomainError("expert.linkedin_error");
		validateAnswers(page.settings.questions,answers);
		return {version,name,organization:"",email:"",via:"linkedin",proof:"",answers};
	}
	if (policy==="linkedin" || policy!=="any" && text("identity")!=="organization") throw new DomainError("expert.verify_error");
	const organization = text("identity") === "organization" ? text("organization") : "";
	const email = organization ? text("email").toLowerCase() : "";
	const provider = text("provider");
	const proof = organization ? "" : provider === "github" || provider === "x" ? socialProof(page.identity, provider)
		: parseHttpsUrl(completeUrl(text("proof")));
	if (text("identity") === "organization" && (!organization || !email || !(page.identity.work ?? [page.identity.email]).includes(email))) throw new DomainError("expert.verify_error");
	if (organization.length > 120 || (!organization && !proof)) throw new DomainError("expert.identity_error");
	validateAnswers(page.settings.questions, answers);
	return { version, name, organization, email, proof: proof ?? "", answers };
}
