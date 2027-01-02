import { z } from "zod";
import { DomainError } from "./errors";
import { slugify } from "./text";

export const ROLES = ["owner", "maintainer", "contributor"] as const;
/** Where an invited person is known. "site" is an account here, by the address of its page. */
export const NETWORKS = ["site", "github", "x", "email"] as const;
export const teamRows = z.array(z.object({
	id: z.string(), role: z.enum(ROLES), visible: z.boolean(), profile: z.string().nullable(),
	handle: z.string().nullable(), network: z.enum(NETWORKS).nullable(),
}));
export const invitationRows = z.array(z.object({
	id: z.string(), page: z.string(), role: z.enum(ROLES), visible: z.boolean(),
}));
export type TeamMember = z.infer<typeof teamRows>[number];
export type Invitation = z.infer<typeof invitationRows>[number];
export type TeamChange =
	| { member: string; operation: TeamMember["role"] | "remove" | "cancel" | "show" | "hide" }
	| { member: null; operation: Invitation["role"]; network: typeof NETWORKS[number]; identifier: string };

export function socialProfile({ network, handle }: Pick<TeamMember, "network" | "handle">) {
	if (!handle || (network !== "x" && network !== "github")) return null;
	const domain = network === "x" ? "x.com" : "github.com";
	return `https://${domain}/${encodeURIComponent(handle.replace(/^@/, ""))}`;
}

export function validHandle(network: "github" | "x", identifier: string) {
	return network === "github" ? /^(?!.*--)[a-z0-9]([a-z0-9-]{0,37}[a-z0-9])?$/.test(identifier)
		: /^[a-z0-9_]{1,15}$/.test(identifier);
}

export function teamChange(form: FormData): TeamChange {
	const operation = String(form.get("operation"));
	const member = String(form.get("member") ?? "");
	if (member) {
		const choice = z.enum([...ROLES, "remove", "cancel", "show", "hide"]).safeParse(operation);
		if (!choice.success) throw new DomainError("error.team.changed");
		return { member, operation: choice.data };
	}
	const input = String(form.get("identifier") ?? "").trim();
	// A pasted profile address or an email says where the person is known, whatever was ticked.
	const [, host, name] = /^(?:https?:\/\/)?(?:www\.)?(github\.com|x\.com|twitter\.com)\/@?([\w-]+)\/?$/i.exec(input) ?? [];
	const network = host ? (host.toLowerCase() === "github.com" ? "github" : "x")
		: z.email().safeParse(input.toLowerCase()).success ? "email" : z.enum(NETWORKS).safeParse(form.get("network")).data;
	const typed = (name ?? input).toLowerCase();
	const identifier = network === "email" ? typed : network === "site" ? slugify(typed) : typed.replace(/^@/, "");
	if (operation === "owner" && (network === "email" || network === "site")) throw new DomainError("error.team.owner_handle");
	if (network === "site" && !identifier) throw new DomainError("error.team.unknown");
	if (!network || (operation !== "owner" && operation !== "maintainer" && operation !== "contributor")
		|| !(network === "site" || (network === "email" ? z.email().max(254).safeParse(identifier).success
			: validHandle(network, identifier)))) throw new DomainError("error.team.identifier");
	return { member: null, operation, network, identifier };
}
