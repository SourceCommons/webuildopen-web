/**
 * A stand-in for a Supabase project, on this computer only: a real PostgreSQL
 * with our migrations, the real PostgREST that Supabase uses, and a minimal
 * sign-in server. It proves the adapters work without calling any service.
 *
 * Needs two programs, given by POSTGRES_BIN (a folder) and POSTGREST_BIN.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { chownSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, request as forward } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { POSTGRES_BIN, POSTGREST_BIN } = process.env;
if (!POSTGRES_BIN || !POSTGREST_BIN) {
	throw new Error("Set POSTGRES_BIN and POSTGREST_BIN. See tests/supabase/local-supabase.ts.");
}
const PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54_321);
const REST_PORT = PORT + 1;
const DB_PORT = PORT + 2;

// PostgreSQL ------------------------------------------------------------------

const folder = mkdtempSync(join(tmpdir(), "local-supabase-"));
// PostgreSQL refuses to run as root.
const uid = process.getuid?.() === 0 ? Number(execFileSync("id", ["-u", "postgres"], { encoding: "utf8" })) : undefined;
if (uid !== undefined) chownSync(folder, uid, uid);
const owner = uid === undefined ? {} : { uid };
const data = join(folder, "data");
execFileSync(join(POSTGRES_BIN, "initdb"), ["-D", data, "-U", "postgres", "-E", "UTF8", "--locale=C.UTF-8", "-A", "trust"], owner);
const database = spawn(
	join(POSTGRES_BIN, "postgres"),
	["-D", data, "-p", String(DB_PORT), "-k", folder, "-c", "listen_addresses=127.0.0.1", "-c", "fsync=off"],
	{ ...owner, stdio: ["ignore", "ignore", "pipe"] },
);
database.stderr.on("data", (line: Buffer) => {
	if (/ERROR|FATAL/.test(String(line))) process.stderr.write(line);
});

const psql = (args: string[], input?: string) =>
	execFileSync(
		join(POSTGRES_BIN, "psql"),
		["-h", "127.0.0.1", "-p", String(DB_PORT), "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qAt", ...args],
		{ input, encoding: "utf8" },
	);
for (let attempt = 0; ; attempt++) {
	try {
		execFileSync(join(POSTGRES_BIN, "pg_isready"), ["-h", "127.0.0.1", "-p", String(DB_PORT), "-U", "postgres"]);
		break;
	} catch (error) {
		if (attempt > 50) throw error;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}

const root = join(import.meta.dirname, "../..");
psql(["-f", join(root, "tests/database/supabase-stub.sql")]);
for (const file of readdirSync(join(root, "supabase/migrations")).toSorted()) {
	psql(["-f", join(root, "supabase/migrations", file)]);
}
psql([], "create role authenticator login noinherit; grant anon, authenticated to authenticator;");

// Tokens, signed with an asymmetric key like in a new Supabase project ---------

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: randomUUID(), alg: "ES256", use: "sig", key_ops: ["verify"] };
const jwks = JSON.stringify({ keys: [jwk] });
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

function newSession(user: { id: string; email: string }) {
	const sessionId = randomUUID();
	psql(["-v", `id=${user.id}`, "-v", `session=${sessionId}`], "insert into auth.sessions (id, user_id) values (:'session', :'id');");
	const now = Math.floor(Date.now() / 1000);
	const lifetime = 3600;
	const body = `${encode({ alg: "ES256", typ: "JWT", kid: jwk.kid })}.${encode({
		iss: `http://localhost:${PORT}/auth/v1`, sub: user.id, aud: "authenticated", role: "authenticated",
		email: user.email, iat: now, exp: now + lifetime, session_id: sessionId, is_anonymous: false,
	})}`;
	const signature = sign("sha256", Buffer.from(body), { key: privateKey, dsaEncoding: "ieee-p1363" });
	return {
		access_token: `${body}.${signature.toString("base64url")}`, token_type: "bearer", expires_in: lifetime,
		expires_at: now + lifetime, refresh_token: randomUUID(),
		user: { ...user, aud: "authenticated", role: "authenticated", email: user.email, app_metadata: {}, user_metadata: {} },
	};
}

// PostgREST -------------------------------------------------------------------

const keys = join(folder, "jwks.json");
writeFileSync(keys, jwks);
const rest = spawn(POSTGREST_BIN, [], {
	env: {
		PGRST_DB_URI: `postgres://authenticator@127.0.0.1:${DB_PORT}/postgres`, PGRST_DB_SCHEMAS: "public",
		PGRST_DB_ANON_ROLE: "anon", PGRST_JWT_SECRET: `@${keys}`, PGRST_DB_MAX_ROWS: "1000",
		PGRST_SERVER_HOST: "127.0.0.1", PGRST_SERVER_PORT: String(REST_PORT), PGRST_LOG_LEVEL: "crit",
	},
	stdio: "ignore",
});

// Sign-in: anyone picks a name, exactly like a provider would answer ------------

const people = new Map<string, { id: string; email: string; identities: { provider: string; identity_data: { user_name: string } }[] }>();
const files = new Map<string, Buffer>();
const codes = new Map<string, { user: { id: string; email: string }; challenge: string }>();

function person(name: string, google: boolean) {
	const known = people.get(name);
	if (known) return known;
	const user = {
		id: randomUUID(), email: `${name.toLowerCase()}@example.org`,
		identities: [{ provider: google ? "google" : "github", identity_data: { user_name: name } }],
	};
	psql(["-v", `id=${user.id}`, "-v", `email=${user.email}`, "-v", `name=${name}`, "-v", `provider=${google ? "google" : "github"}`], `
		insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values (
			:'id', :'email', jsonb_build_object('provider', :'provider'::text),
			jsonb_build_object('user_name', :'name', 'full_name', 'Private Name', 'email', :'email')
		);`);
	if (name === "Camille") psql(["-v", `id=${user.id}`], "insert into public.superadmins(profile_id) values (:'id');");
	// What the site would have kept from GitHub at sign-in.
	if (!google) psql(["-v", `id=${user.id}`, "-v", "url=https://github.com/someone/racines"], `
		insert into public.github_repositories (profile_id, repositories) values (:'id', jsonb_build_array(jsonb_build_object(
			'name', 'someone/racines', 'url', :'url', 'description', 'Dessiner un arbre de famille avec les siens', 'license', 'MIT'
		)));`);
	people.set(name, user);
	return user;
}

async function readBody(request: IncomingMessage): Promise<Record<string, string>> {
	const chunks: Buffer[] = [];
	for await (const chunk of request) chunks.push(chunk as Buffer);
	return chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString()) : {};
}

const server = createServer((request, response) => {
	const url = new URL(request.url ?? "/", `http://localhost:${PORT}`);
	const json = (status: number, body: object) => {
		response.writeHead(status, { "Content-Type": "application/json", "X-Supabase-Api-Version": "2024-01-01" });
		response.end(JSON.stringify(body));
	};

	if (url.pathname.startsWith("/rest/v1/")) {
		const headers = { ...request.headers };
		// The platform swaps the publishable key for the anonymous role.
		if (headers.authorization === `Bearer ${request.headers.apikey}`) delete headers.authorization;
		const proxied = forward(
			{ host: "127.0.0.1", port: REST_PORT, path: `/${url.pathname.slice(9)}${url.search}`, method: request.method, headers },
			(answer) => {
				response.writeHead(answer.statusCode ?? 502, answer.headers);
				answer.pipe(response);
			},
		);
		proxied.on("error", () => json(503, { message: "PostgREST is not ready" }));
		request.pipe(proxied);
		return;
	}
	// The files people send. Like the platform, only in the folder of whoever signed the request.
	const file = /^\/storage\/v1\/object\/(?:public\/)?avatars(?:\/([\w./-]+))?$/.exec(url.pathname);
	if (file) {
		const name = file[1] ?? "";
		const claims = request.headers.authorization?.split(".")[1] ?? "";
		const isOwner = (path: string) => path.startsWith(`${JSON.parse(Buffer.from(claims, "base64url").toString() || "{}").sub}/`);
		void (async () => {
			const chunks: Buffer[] = [];
			for await (const chunk of request) chunks.push(chunk as Buffer);
			const body = Buffer.concat(chunks);
			if (request.method === "GET") {
				const found = files.get(name);
				response.writeHead(found ? 200 : 404, { "Content-Type": "image/png" });
				return response.end(found);
			}
			if (request.method === "DELETE") {
				const { prefixes } = JSON.parse(body.toString()) as { prefixes: string[] };
				for (const one of prefixes.filter(isOwner)) {
					files.delete(one);
					psql(["-v", `name=${one}`], "delete from storage.objects where bucket_id = 'avatars' and name = :'name';");
				}
				return json(200, []);
			}
			if (!isOwner(name)) return json(403, { message: "Refused" });
			files.set(name, body);
			psql(["-v", `name=${name}`], "insert into storage.objects (bucket_id, name) values ('avatars', :'name');");
			return json(200, { Key: `avatars/${name}`, Id: randomUUID() });
		})();
		return;
	}
	// The files of prompts go through the access rules of the database, like on the platform.
	const sent = /^\/storage\/v1\/object\/prompt-files(?:\/([\w./-]+))?$/.exec(url.pathname);
	if (sent) {
		const name = sent[1] ?? "";
		const claims = Buffer.from(request.headers.authorization?.split(".")[1] ?? "", "base64url").toString();
		const asReader = (query: string, values: Record<string, string>) => psql(
			["-v", `claims=${claims || "{}"}`, ...Object.entries(values).flatMap(([key, value]) => ["-v", `${key}=${value}`])],
			`begin; set local role ${claims ? "authenticated" : "anon"}; select set_config('request.jwt.claims', :'claims', true) \\g /dev/null\n${query} commit;`,
		).trim();
		void (async () => {
			const chunks: Buffer[] = [];
			for await (const chunk of request) chunks.push(chunk as Buffer);
			const body = Buffer.concat(chunks);
			try {
				if (request.method === "GET") {
					const found = asReader("select name from storage.objects where bucket_id = 'prompt-files' and name = :'name';", { name });
					response.writeHead(found ? 200 : 404, { "Content-Type": "application/octet-stream" });
					return response.end(found ? files.get(name) : "");
				}
				if (request.method === "DELETE") {
					for (const one of (JSON.parse(body.toString()) as { prefixes: string[] }).prefixes) {
						asReader("delete from storage.objects where bucket_id = 'prompt-files' and name = :'name';", { name: one });
					}
					return json(200, []);
				}
				asReader("insert into storage.objects (bucket_id, name, metadata) values ('prompt-files', :'name', jsonb_build_object('size', :'size'::bigint));", { name, size: String(body.length) });
				files.set(name, body);
				return json(200, { Key: `prompt-files/${name}`, Id: randomUUID() });
			} catch {
				return json(403, { message: "Refused" });
			}
		})();
		return;
	}
	void (async () => {
		switch (url.pathname) {
			case "/health":
				return json(200, {});
			// Stands in for Workers AI: says each text again, marked with its language.
			case "/text-model": {
				const { input } = (await readBody(request)) as unknown as { input: { messages: { content: string }[] } };
				const [rules, text] = input.messages.map((message) => message.content);
				const lang = /to (\w+) for/.exec(rules ?? "")?.[1] === "French" ? "fr" : "en";
				return json(200, { response: (text ?? "").replace(/<([\w-]+)>([^<]*)<\/\1>/g, `<$1>$2 (${lang})</$1>`) });
			}
			case "/auth/v1/.well-known/jwks.json":
				response.writeHead(200, { "Content-Type": "application/json" });
				return response.end(jwks);
			case "/auth/v1/settings":
				// X is left off, to check that its button then stays away.
				return json(200, { external: { google: true, github: true, email: true, apple: false } });
			case "/auth/v1/user":
			case "/auth/v1/user/identities/authorize": {
				const claims = request.headers.authorization?.split(".")[1] ?? "";
				const id = JSON.parse(Buffer.from(claims, "base64url").toString() || "{}").sub;
				const user = [...people.values()].find((one) => one.id === id);
				if (!user) return json(401, {});
				if (url.pathname === "/auth/v1/user") return json(200, user);
				url.pathname = "/confirm-link";
				url.searchParams.set("owner", id);
				return json(200, { url: url.href });
			}
			case "/confirm-link": {
				const user = [...people.values()].find((one) => one.id === url.searchParams.get("owner"));
				if (!user || url.searchParams.get("provider") !== "github") return json(400, {});
				if (!url.searchParams.has("confirmed")) {
					response.writeHead(200, { "Content-Type": "text/html" });
					url.searchParams.set("confirmed", "yes");
					return response.end(`<a href="${url.href.replaceAll("&", "&amp;")}">Confirm GitHub</a>`);
				}
				user.identities.push({ provider: "github", identity_data: { user_name: "example-github" } });
				const code = randomUUID();
				codes.set(code, { user, challenge: url.searchParams.get("code_challenge") ?? "" });
				response.writeHead(302, { Location: `${url.searchParams.get("redirect_to")}?code=${code}` });
				return response.end();
			}
			case "/auth/v1/authorize": {
				const google = url.searchParams.get("provider") === "google";
				const name = url.searchParams.get("as");
				if (!name) {
					response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
					const choices = google ? ["Alice", "Bob"] : ["Émile", "Ruth", "Camille"];
					const links = choices.map((one) => {
						url.searchParams.set("as", one);
						return `<li><a href="${(url.pathname + url.search).replaceAll("&", "&amp;")}">${one}</a></li>`;
					});
					return response.end(`<title>Fake ${url.searchParams.get("provider")}</title><ul>${links.join("")}</ul>`);
				}
				const code = randomUUID();
				codes.set(code, { user: person(name, google), challenge: url.searchParams.get("code_challenge") ?? "" });
				response.writeHead(302, { Location: `${url.searchParams.get("redirect_to")}?code=${code}` });
				return response.end();
			}
			case "/auth/v1/token": {
				const { auth_code: code = "", code_verifier: verifier = "" } = await readBody(request);
				const known = codes.get(code);
				codes.delete(code);
				const challenge = createHash("sha256").update(verifier).digest("base64url");
				if (known?.challenge !== challenge) return json(400, { code: "bad_code_verifier", msg: "Refused" });
				return json(200, newSession(known.user));
			}
			case "/auth/v1/otp": {
				const { email = "" } = await readBody(request);
				return email.startsWith("slow")
					? json(429, { code: "over_email_send_rate_limit", msg: "Too many" })
					: json(200, {});
			}
			case "/auth/v1/logout":
				response.writeHead(204);
				return response.end();
			default:
				return json(404, {});
		}
	})();
});
server.listen(PORT, "127.0.0.1", () => console.log(`Local Supabase stand-in on http://localhost:${PORT}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.on(signal, () => {
		rest.kill();
		database.kill("SIGINT");
		process.exit(0);
	});
}
