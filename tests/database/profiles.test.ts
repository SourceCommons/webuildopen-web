import { beforeAll, describe, expect, it } from "vitest";
import { openDatabase, type Visitor } from "./database";

type Database = Awaited<ReturnType<typeof openDatabase>>;
let base: Database;
let selected: number;
let ruth: { id: string; page: string };

const save = (who: Visitor, lang: string, name: string, summary: string, body = "", url: string | null = null, drawing: number | null = null) =>
	base.as(who, "select save_profile($1, $2, $3, $4, $5, $6)", [lang, name, summary, body, url, drawing]);
// Sign-up randomly reserves a different drawing for each person.
const freeDrawing = async (who: string) => (await base.as<{ drawing: number }>(who,
	"select d as drawing from generate_series(0,2399) d where d <> all(taken_drawings()) limit 1",
))[0]!.drawing;
const texts = (page: string) =>
	base.as<{ lang: string; provenance: string; slug: string; title: string; summary: string }>(
		null, "select lang, provenance, slug, title, summary from item_texts where item_id = $1 order by lang", [page],
	);

beforeAll(async () => {
	base = await openDatabase();
	ruth = await base.signUp("Ruth");
}, 60_000);

describe("a profile", () => {
	it("takes the public photo of GitHub, and of no other service", async () => {
		const photoFor = async (provider: string, address: string) => {
			const { rows } = await base.db.query<{ photo: string | null }>(
				`with someone as (
					insert into auth.users (raw_app_meta_data, raw_user_meta_data)
					values (jsonb_build_object('provider', $1::text), jsonb_build_object('user_name', 'x', 'avatar_url', $2::text)) returning id
				) select id from someone`, [provider, address],
			);
			const found = await base.db.query<{ photo: string | null }>("select photo from profiles where id = $1", [(rows[0] as unknown as { id: string }).id]);
			return found.rows[0]?.photo;
		};
		expect(await photoFor("github", "https://avatars.githubusercontent.com/u/123?v=4")).toBe("https://avatars.githubusercontent.com/u/123");
		expect(await photoFor("github", "https://evil.example/u/123")).toBeNull();
		expect(await photoFor("github", "https://avatars.githubusercontent.com/u/123/../x")).toBeNull();
		expect(await photoFor("google", "https://avatars.githubusercontent.com/u/123")).toBeNull();
	});

	it("starts in the language of the first words, and the other one waits for its translation", async () => {
		const [initial] = await base.as<{ own_drawing: number }>(null, "select own_drawing from profiles where id = $1", [ruth.id]);
		selected = initial!.own_drawing;
		await save(ruth.id, "fr", "Ruth", "Lit de vieux registres.", "", "https://example.org/ruth", selected);
		expect(await texts(ruth.page)).toEqual([
			{ lang: "en", provenance: "pending", slug: "ruth", title: "", summary: "" },
			{ lang: "fr", provenance: "original", slug: "ruth", title: "Ruth", summary: "Lit de vieux registres." },
		]);
		const [profile] = await base.as(null, "select drawing, display_name from profiles where id = $1", [ruth.id]);
		expect(profile).toEqual({ drawing: selected, display_name: "Ruth" });
		const [item] = await base.as(null, "select url from items where id = $1", [ruth.page]);
		expect(item).toEqual({ url: "https://example.org/ruth" });
		const [job] = await base.as<{ job: { target: string; lang: string } }>(ruth.id, "select claim_translation() as job");
		expect(job?.job).toMatchObject({ target: ruth.page, lang: "en" });
	});

	it("keeps the name of the person in a translation, and in both languages", async () => {
		const [source] = await base.as<{ at: string }>(null, "select updated_at::text as at from item_texts where item_id = $1 and provenance = 'original'", [ruth.page]);
		const [saved] = await base.as(ruth.id, "select save_translation('item', $1, 'en', $2, $3::jsonb) as saved", [
			ruth.page, source?.at, JSON.stringify({ title: "Pity", summary: "Reads old registers.", body: "", already: "", todo: "" }),
		]);
		expect(saved).toEqual({ saved: true });
		expect((await texts(ruth.page))[0]).toMatchObject({ provenance: "automatic", title: "Ruth", slug: "ruth", summary: "Reads old registers." });

		// A new name alone, typed on the translated page, leaves the translation to the machine.
		await save(ruth.id, "en", "Ruth Archer", "Reads old registers.", "", "https://example.org/ruth", selected);
		expect((await texts(ruth.page)).map((row) => [row.lang, row.provenance, row.title, row.slug])).toEqual([
			["en", "automatic", "Ruth Archer", "ruth-archer"], ["fr", "original", "Ruth Archer", "ruth-archer"],
		]);
		const [waiting] = await base.as<{ job: unknown }>(ruth.id, "select claim_translation() as job");
		expect(waiting?.job).toBeNull();
		// Her own words in English are hers from then on.
		await save(ruth.id, "en", "Ruth Archer", "I read old registers.");
		expect((await texts(ruth.page))[0]).toMatchObject({ provenance: "reviewed", summary: "I read old registers." });
		const former = await base.as(null, "select lang from slug_redirects where slug = 'ruth' and item_id = $1 order by lang", [ruth.page]);
		expect(former).toEqual([{ lang: "en" }, { lang: "fr" }]);
	});

	it("follows a new name given with the first words", async () => {
		const someone = await base.signUp("Paul");
		await save(someone.id, "fr", "Paule", "Dessine des cartes.");
		expect((await texts(someone.page)).map((row) => row.slug)).toEqual(["paule", "paule"]);
		expect(await base.as(null, "select lang from slug_redirects where slug = 'paul' order by lang")).toEqual([{ lang: "en" }, { lang: "fr" }]);
		await save(someone.id, "fr", "Paul", "Dessine des cartes.");
		expect((await texts(someone.page))[1]).toMatchObject({ slug: "paul", title: "Paul" });
	});

	it("never takes the original for its own translation", async () => {
		const someone = await base.signUp("Nour");
		await save(someone.id, "fr", "Nour", "Cartographie des sentiers.");
		// The English form shows the French words while the translation is awaited.
		await save(someone.id, "en", "Nour", "Cartographie des sentiers.", "", null, await freeDrawing(someone.id));
		expect((await texts(someone.page))[0]).toMatchObject({ lang: "en", provenance: "pending", summary: "" });
		const [job] = await base.as<{ job: { target: string } }>(someone.id, "select claim_translation() as job");
		expect(job?.job.target).toBe(someone.page);
	});

	it("does not mistake the original for a translation that just arrived", async () => {
		const someone = await base.signUp("Lina");
		await save(someone.id, "fr", "Lina", "Cartes de quartier.");
		const [job] = await base.as<{ job: { source_at: string } }>(someone.id, "select claim_translation() as job");
		await base.as(someone.id, "select save_translation('item', $1, 'en', $2, $3::jsonb)", [
			someone.page, job?.job.source_at, JSON.stringify({ title: "Lina", summary: "Neighbourhood maps.", body: "", already: "", todo: "" }),
		]);
		await save(someone.id, "en", "Lina", "Cartes de quartier.", "", null, await freeDrawing(someone.id));
		expect((await texts(someone.page))[0]).toMatchObject({ provenance: "automatic", summary: "Neighbourhood maps." });
	});

	it("lets a person erase their own words", async () => {
		const someone = await base.signUp("Inès");
		await save(someone.id, "fr", "Inès", "Dessine.");
		await save(someone.id, "en", "Inès", "Draws.");
		await save(someone.id, "fr", "Inès", "");
		await save(someone.id, "en", "Inès", "");
		expect((await texts(someone.page)).map((row) => row.summary)).toEqual(["", ""]);
	});

	it("gives the address of a photo while it is shown, or to its owner", async () => {
		const someone = await base.signUp("Zoé");
		await base.db.query("update profiles set photo = 'https://avatars.githubusercontent.com/u/9' where id = $1", [someone.id]);
		const photo = (who: Visitor) => base.as(who, "select is_shown from photo_of($1)", [someone.id]);
		expect(await photo(null)).toEqual([{ is_shown: true }]);
		await save(someone.id, "fr", "Zoé", "", "", null, await freeDrawing(someone.id));
		expect(await photo(null)).toEqual([]);
		expect(await photo(someone.id)).toEqual([{ is_shown: false }]);
		await expect(base.as(null, "select photo from profiles")).rejects.toThrow(/permission denied/);
	});

	it("written first in English is translated into French", async () => {
		const someone = await base.signUp("Ada");
		await save(someone.id, "en", "Ada", "Draws maps.");
		expect((await texts(someone.page)).map((row) => [row.lang, row.provenance, row.slug])).toEqual([
			["en", "original", "ada"], ["fr", "pending", "ada"],
		]);
		const [job] = await base.as<{ job: { target: string; lang: string } }>(someone.id, "select claim_translation() as job");
		expect(job?.job).toMatchObject({ target: someone.page, lang: "fr" });
	});

	it("cannot be changed once hidden", async () => {
		const someone = await base.signUp("Hidden");
		await base.db.query("update items set status = 'hidden' where id = $1", [someone.page]);
		await expect(save(someone.id, "fr", "Other", "")).rejects.toThrow("error.edit.not_yours");
	});

	it("only changes one's own page, with valid values", async () => {
		await expect(save(null, "fr", "Ruth", "")).rejects.toThrow(/permission denied/);
		await expect(save(ruth.id, "fr", "Ruth", "", "", "javascript:alert(1)")).rejects.toThrow(/https_url/);
		await expect(save(ruth.id, "fr", "Ruth", "", "", null, 10_000)).rejects.toThrow(/drawing/);
		await expect(save(ruth.id, "de", "Ruth", "")).rejects.toThrow("error.item.unknown");
		await expect(base.as(ruth.id, "update profiles set photo = 'https://avatars.githubusercontent.com/u/1'")).rejects.toThrow(/permission denied/);
	});
});
