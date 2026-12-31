import { LIMITS } from "../domain/limits";
import { parseHttpsUrl, completeUrl } from "../domain/urls";
import { z } from "zod";

/** Only GitHub gives tokens that start like this. */
export function isGithubToken(token: unknown): token is string {
	return typeof token === "string" && /^gh[ou]_\w+$/.test(token);
}

export const githubSchema = z.object({
	private: z.boolean().optional(),
	name: z.string().nullish(),
	description: z.string().nullish(),
	license: z.object({ spdx_id: z.string().nullish(), name: z.string().nullish() }).nullish(),
	owner: z.object({ login: z.string(), type: z.string().optional() }).nullish(),
	homepage: z.string().nullish(),
	language: z.string().nullish(),
	topics: z.array(z.string()).nullish(),
});

/** A licence the source does not state clearly stays unknown. */
export function cleanLicense(value: unknown): string | null {
	if (typeof value !== "string" || !value.trim()) return null;
	if (/^(noassertion|other|unknown|none)$/i.test(value.trim())) return null;
	return value.trim().slice(0, LIMITS.license).toWellFormed();
}

export function githubLicense(license: z.infer<typeof githubSchema>["license"]) {
	return cleanLicense(license?.spdx_id) ?? cleanLicense(license?.name);
}

export function publicHomepage(value?: string | null) {
	return value ? parseHttpsUrl(completeUrl(value)) : null;
}

/** Only plain prose, skipping badges, headings, HTML and code samples. */
export function readmeSummary(text: string): string {
	const paragraphs = text.slice(0, 32_768)
		.replace(/```[^]*?(?:```|$)/g, "\n\n")
		.replace(/<!--[^]*?(?:-->|$)/g, "\n\n")
		.split(/\n\s*\n/);
	for (const block of paragraphs) {
		const line = block.split("\n").filter(part => !/^\s*(?:[#<>!|*-]|\[!|\[.*\]:|\d+\.|={3,})/.test(part))
			.join(" ").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
		if (line.length >= 25 && !/https?:|[<>{}]/.test(line)) return line;
	}
	return "";
}
