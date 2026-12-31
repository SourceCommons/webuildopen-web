import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite, type Results } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";

const root = join(import.meta.dirname, "../..");

/** Someone sending a request: an account id, or null without an account. */
export type Visitor = string | null;

const migrations = join(root, "supabase/migrations");

/** A PostgreSQL in memory with our migrations, or only some, and the roles Supabase gives. */
export async function openDatabase(files = readdirSync(migrations).toSorted()) {
	const db = await PGlite.create({ extensions: { pg_trgm, unaccent } });
	await db.exec(readFileSync(join(root, "tests/database/supabase-stub.sql"), "utf8"));
	for (const file of files) {
		await db.exec(readFileSync(join(migrations, file), "utf8"));
	}

	return {
		db,
		/** Runs one statement the way the API does: with the role and token of a visitor. */
		async as<Row = Record<string, unknown>>(visitor: Visitor, sql: string, values: unknown[] = []): Promise<Row[]> {
			const result = await db.transaction(async (tx): Promise<Results<Row>> => {
				const claims = visitor ? JSON.stringify({ sub: visitor, role: "authenticated", session_id: visitor }) : "";
				await tx.query("select set_config('request.jwt.claims', $1, true)", [claims]);
				await tx.exec(`set local role ${visitor ? "authenticated" : "anon"}`);
				return tx.query<Row>(sql, values);
			});
			return result.rows;
		},
		/** A new account, as Supabase Auth creates it. Returns its id and its page. */
		async signUp(name: string, provider = "github") {
			const { rows } = await db.query<{ id: string }>(
				`insert into auth.users (email, raw_app_meta_data, raw_user_meta_data)
				values ($1, jsonb_build_object('provider', $2::text),
					jsonb_build_object('user_name', $3::text, 'full_name', 'Private Name', 'email', $1::text))
				returning id`,
				[`${name.toLowerCase()}@example.org`, provider, name],
			);
			const id = rows[0]?.id ?? "";
			await db.query("insert into auth.sessions (id, user_id) values ($1, $1)", [id]);
			const page = await db.query<{ item_id: string }>("select item_id from profiles where id = $1", [id]);
			return { id, page: page.rows[0]?.item_id ?? "" };
		},
	};
}

export function newItem(title: string, more: Record<string, unknown> = {}) {
	return {
		type: "project", isMissing: false, lang: "fr", title, summary: "Sert à essayer.", url: null,
		license: null, spaces: [], ...more,
	};
}
