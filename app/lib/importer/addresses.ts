import { parsePastedUrl } from "../domain/urls";
import type { ItemType } from "../domain/types";

export interface RepositoryAddress {
	host: "github" | "huggingface";
	/** What this kind of repository usually holds. */
	type: ItemType;
	owner: string;
	name: string;
	url: string;
}

const SAFE_NAME = /^(?!\.{1,2}$)[\w.-]{1,100}$/;

/** Recognises GitHub repositories and Hugging Face models, datasets and spaces. */
export function parseRepositoryAddress(address: string): RepositoryAddress | null {
	const href = parsePastedUrl(address);
	if (!href) return null;
	const url = new URL(href);
	const host = url.hostname.toLowerCase().replace(/^www\./, "");
	const parts = url.pathname.split("/").filter(Boolean);

	if (host === "github.com") {
		const [owner, rawName] = parts;
		const name = rawName?.replace(/\.git$/, "");
		if (!owner || !name || !SAFE_NAME.test(owner) || !SAFE_NAME.test(name)) return null;
		return { host: "github", type: "project", owner, name, url: `https://github.com/${owner}/${name}` };
	}
	if (host === "huggingface.co" || host === "hf.co") {
		const kind = parts[0] === "datasets" || parts[0] === "spaces" ? parts[0] : null;
		const [owner, name] = kind ? parts.slice(1) : parts;
		if (!owner || !name || !SAFE_NAME.test(owner) || !SAFE_NAME.test(name)) return null;
		const type = kind === "datasets" ? "data" : kind === "spaces" ? "project" : "model";
		const path = [kind, owner, name].filter(Boolean).join("/");
		return { host: "huggingface", type, owner, name, url: `https://huggingface.co/${path}` };
	}
	return null;
}

/** "old-map_reader" becomes "Old map reader". */
export function readableName(name: string): string {
	const text = name.replace(/[-_.]+/g, " ").trim();
	return text.charAt(0).toUpperCase() + text.slice(1);
}
