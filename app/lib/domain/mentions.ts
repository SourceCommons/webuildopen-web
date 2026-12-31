/** What a well-known address points to, so that it can be shown with a readable name. */
export interface Mention {
	kind: "account" | "post" | "repository";
	/** "@ruth" or "ruth/letters". */
	name: string;
	site: "X" | "Hugging Face" | "GitHub";
}

const NOT_ACCOUNTS: Record<Mention["site"], ReadonlySet<string>> = {
	X: new Set("compose explore hashtag home i intent jobs login logout messages notifications privacy search settings share signup tos".split(" ")),
	"Hugging Face": new Set("api blog chat collections datasets docs enterprise join learn login models new organizations papers posts pricing settings spaces tasks".split(" ")),
	GitHub: new Set("about apps collections contact customer-stories enterprise events explore features issues login marketplace new notifications orgs pricing pulls readme search security settings signup sponsors stars team topics trending users".split(" ")),
};
const HOSTS: Record<string, Mention["site"]> = {
	"x.com": "X", "twitter.com": "X", "mobile.twitter.com": "X", "huggingface.co": "Hugging Face", "hf.co": "Hugging Face", "github.com": "GitHub",
};

/**
 * Recognises accounts, posts and repositories from their address alone: nothing is
 * asked to these sites. Null for any other address, which is shown as it is.
 */
export function parseMention(address: string): Mention | null {
	if (!URL.canParse(address)) return null;
	const url = new URL(address);
	const site = HOSTS[url.hostname.toLowerCase().replace(/^www\./, "")];
	if (!site || url.protocol !== "https:" || url.port || url.username || url.hash) return null;
	const parts = url.pathname.split("/").filter(Boolean);
	if (!parts.every((part) => /^[\w.-]{1,100}$/.test(part))) return null;

	if (site === "X") {
		const [account = "", word, id, ...rest] = parts;
		if (!/^\w{1,15}$/.test(account) || NOT_ACCOUNTS.X.has(account.toLowerCase())) return null;
		if (parts.length === 1) return { kind: "account", name: `@${account}`, site };
		return word === "status" && /^\d+$/.test(id ?? "") && rest.length === 0 ? { kind: "post", name: `@${account}`, site } : null;
	}
	if (url.search) return null;
	const inside = site === "Hugging Face" && (parts[0] === "datasets" || parts[0] === "spaces") ? parts.slice(1) : parts;
	const [owner = "", name, ...rest] = inside;
	if (!owner || rest.length > 0 || (inside === parts && NOT_ACCOUNTS[site].has(owner.toLowerCase()))) return null;
	if (name) return { kind: "repository", name: `${owner}/${name.replace(/\.git$/, "")}`, site };
	return inside === parts ? { kind: "account", name: `@${owner}`, site } : null;
}

/** Where a GitHub repository lists what is left to do. Null for any other address. */
export function openIssues(address: string): string | null {
	const url = URL.canParse(address) ? new URL(address) : null;
	const path = url && /^(www\.)?github\.com$/i.test(url.hostname) ? repositoryPath(address) : null;
	return path && `https://github.com${path}/issues`;
}

const GITLABS = new Set("gitlab.com framagit.org salsa.debian.org forge.apps.education.fr".split(" "));
const FORGES = new Set("github.com codeberg.org bitbucket.org git.sr.ht gitee.com huggingface.co hf.co".split(" "));
const NOT_OWNERS = new Set("admin api dashboard explore groups help search topics users user".split(" "));

/**
 * "/ruth/letters" for the address of a repository, whatever its host, or of a file
 * inside it. Null when the address does not tell for sure: it is then shown whole.
 */
export function repositoryPath(address: string): string | null {
	if (!URL.canParse(address)) return null;
	const url = new URL(address);
	const host = url.hostname.toLowerCase().replace(/^www\./, "");
	if (url.protocol !== "https:") return null;
	let parts = url.pathname.split("/").filter(Boolean);
	const site = HOSTS[host];
	if (site === "Hugging Face" && (parts[0] === "datasets" || parts[0] === "spaces")) parts = parts.slice(1);
	else if ((site ? NOT_ACCOUNTS[site] : NOT_OWNERS).has(parts[0]?.toLowerCase() ?? "")) return null;
	// GitLab puts projects inside groups of groups, then "/-/" before anything else.
	const inside = parts.indexOf("-");
	let names: string[];
	if (GITLABS.has(host) || host.startsWith("gitlab.")) names = inside < 0 ? parts : parts.slice(0, inside);
	else if (FORGES.has(host) || /^(gitea|forgejo)\./.test(host)) names = parts.slice(0, 2);
	// "git.example.org" does not say which forge it runs.
	else if (/^(git|forge)\./.test(host) && (inside >= 0 || parts.length === 2)) names = inside < 0 ? parts : parts.slice(0, inside);
	else return null;
	if (names.length < 2 || !names.every((name) => /^~?[\w.-]{1,100}$/.test(name))) return null;
	return `/${names.join("/").replace(/\.git$/, "")}`;
}
