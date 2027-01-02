import { HOME_ALTERNATES, pageInfo } from "~/lib/views/page";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import legalEn from "~/content/legal.en.json";
import legalFr from "~/content/legal.fr.json";
import roadmap from "~/content/roadmap.json";
import en from "~/content/ui.en.json";
import fr from "~/content/ui.fr.json";
import { formatAgo, formatDate, plural, t, verbBefore } from "~/lib/i18n/messages";

const french: Record<string, string> = fr;
const english: Record<string, string> = en;
const placesOf = (text: string | undefined) => (text?.match(/\{\w+\}/g) ?? []).toSorted();

function sources(directory: string): string {
	return readdirSync(directory, { withFileTypes: true, recursive: true })
		.filter((entry) => entry.isFile() && /\.(tsx?|sql)$/.test(entry.name))
		.map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8"))
		.join("\n");
}

describe("interface texts", () => {
	it("preserves complete summaries and bounds long meta descriptions", () => {
		const describePage = (description: string) => pageInfo("fr", { title: "Atlas", description, alternates: HOME_ALTERNATES });
		const home = `${fr["home.look"]} ${fr["home.intro"]}`;
		expect(describePage(home).description).toBe(home);
		expect(describePage("[[Atlas]] " + "mot ".repeat(75)).description).toMatch(/^Atlas (mot ){30,48}mot…$/);
	});
	it("have the same keys in both languages", () => {
		expect(Object.keys(french).toSorted()).toEqual(Object.keys(english).toSorted());
	});

	it("are never empty, and have the same places to fill", () => {
		for (const key of Object.keys(french)) {
			expect(french[key], key).toBeTruthy();
			expect(english[key], key).toBeTruthy();
			expect(placesOf(french[key]), key).toEqual(placesOf(english[key]));
		}
	});

	it("follow French typography", () => {
		for (const [key, text] of Object.entries(french)) {
			expect(text, key).not.toMatch(/'/);
			expect(text, key).not.toMatch(/ [:;?!»]/);
			expect(text, key).not.toMatch(/« /);
		}
	});

	it("are all used by the code", () => {
		const code = sources("app") + sources("supabase/migrations").replaceAll("'", "\"");
		const isUsed = (key: string) => {
			if (code.includes(`"${key}"`)) return true;
			// Built keys: `flash.${name}`, `verb.${verb}.out`, plural("count.needed").
			const parts = key.split(".");
			return parts.some((_, index) => {
				const start = parts.slice(0, index).join(".");
				return index > 0 && (code.includes(`\`${start}.\${`) || (index === parts.length - 1 && code.includes(`"${start}"`)));
			});
		};
		expect(Object.keys(french).filter((key) => !isUsed(key))).toEqual([]);
	});
});

describe("privacy and terms", () => {
	it("say as much in both languages, with French typography", () => {
		for (const key of ["privacy", "terms"] as const) {
			const shape = ({ sections }: { sections: { text: string[] }[] }) =>
				sections.map(({ text }) => text.map((paragraph) => placesOf(paragraph)));
			expect(shape(legalFr[key])).toEqual(shape(legalEn[key]));
		}
		expect(JSON.stringify([legalFr, roadmap.map((step) => step.fr)])).not.toMatch(/'| [:;?!»]|« /);
	});
});

describe("wording", () => {
	it("picks the plural of each language", () => {
		expect(plural("fr", "count.needed", 1)).toBe("1 projet en a besoin");
		expect(plural("fr", "count.needed", 2)).toBe("2 projets en ont besoin");
		expect(plural("en", "count.needed", 2)).toBe("2 projects need it");
	});

	it("leaves unknown places as they are", () => {
		expect(t("fr", "history.title")).toContain("{title}");
	});

	it("elides before a vowel, in French only", () => {
		expect(verbBefore("fr", "verb.needs.out", "Anciens noms")).toBe("a besoin d’");
		expect(verbBefore("fr", "verb.needs.out", "Registres")).toBe("a besoin de ");
		expect(verbBefore("en", "verb.needs.out", "Old names")).toBe("needs ");
	});

	it("shows the year only when it is not the current one", () => {
		const now = new Date("2026-12-28T12:00:00Z");
		expect(formatDate("fr", "2026-12-27T15:00:00Z", now)).toBe("27 décembre");
		expect(formatDate("en", "2025-12-27T15:00:00Z", now)).toBe("27 December 2025");
		// It is still the evening before in Montréal.
		expect(formatDate("fr", "2027-01-02T01:30:00Z", new Date("2027-01-02T02:00:00Z"), "America/Toronto")).toBe("1er janvier");
	});

	it("says how long ago in words", () => {
		const now = new Date("2026-12-30T01:00:00Z");
		const ago = (iso: string) => [formatAgo("fr", iso, now), formatAgo("en", iso, now)];
		expect(ago("2026-12-30T00:30:00Z")).toEqual(["aujourd’hui", "today"]);
		expect(ago("2026-12-29T23:00:00Z")).toEqual(["hier", "yesterday"]);
		expect(ago("2026-12-26T12:00:00Z")).toEqual(["il y a 4 jours", "4 days ago"]);
		expect(ago("2026-12-23T12:00:00Z")).toEqual(["il y a 1 semaine", "1 week ago"]);
		expect(ago("2026-12-10T12:00:00Z")).toEqual(["il y a 2 semaines", "2 weeks ago"]);
		expect(ago("2026-09-01T12:00:00Z")).toEqual(["il y a 3 mois", "3 months ago"]);
		// Never "last month", which would be false at the end of a month.
		expect(ago("2026-11-29T12:00:00Z")).toEqual(["il y a 1 mois", "1 month ago"]);
		expect(ago("2024-06-01T12:00:00Z")).toEqual(["il y a 2 ans", "2 years ago"]);
	});

	it("only uses the informal French address for the reader’s AI", () => {
		const familiar = /(?<![\p{L}])(tu|ton|ta|tes|toi|te)(?![\p{L}])|(?<![\p{L}])t’|\p{L}e-(la|le|les|moi|lui)(?![\p{L}])/iu;
		for (const [key, text] of Object.entries(fr)) {
			const prompt = ["plain.suggest", "assistant.message", "writing.message", "writing.community"].includes(key) || key.startsWith("writing.which.");
			expect(text, key).not.toMatch(prompt ? /\b(vous|votre|vos)\b/i : familiar);
		}
		expect(JSON.stringify(legalFr)).not.toMatch(familiar);
		expect(fr["writing.message"]).toMatch(/^Aide-moi/);
		expect(fr["assistant.message"]).toMatch(/^Aide-moi/);
	});
});
