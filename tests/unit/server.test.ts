import { LANG_COOKIE, requestLang } from "~/lib/http/lang";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ConfigError, readConfig } from "~/lib/config";
import { visitKey } from "~/lib/http/visit.server";
import { preferredLang } from "~/lib/http/lang";
import { contentSecurityPolicy, isSameOriginRequest } from "~/lib/http/security";
import { safeInternalPath } from "~/lib/i18n/paths";
import { createDemoImporter } from "~/lib/importer/demo";
import { createLiveImporter } from "~/lib/importer/live";
import { emptyDemoState } from "~/lib/session/demo-state";
import { Session } from "~/lib/session/session";
import { seal, unseal } from "~/lib/session/signed-cookie";
import { resolve } from "~/lib/views/rich-text";

const SECRET = "a".repeat(40);
const problems = (env: object) => {
	try {
		readConfig(env);
	} catch (error) {
		if (error instanceof ConfigError) return error.problems.join("\n");
		throw error;
	}
	return "";
};

it("groups visits by page and trusted network address, across languages", async () => {
	const tag = (item: string, ip: string, lang: string) => visitKey(item, new Request("https://test.example/" + lang, {
		headers: { "CF-Connecting-IP": ip, "X-Forwarded-For": lang === "fr" ? "192.0.2.3" : "192.0.2.5" },
	}), SECRET);
	const first = await tag("one", "192.0.2.1", "fr");
	expect(first).toMatch(/^[0-9a-f]{32}$/);
	expect(await tag("one", "192.0.2.1", "en")).toBe(first);
	expect(await tag("two", "192.0.2.1", "fr")).not.toBe(first);
	expect(await tag("one", "192.0.2.2", "fr")).not.toBe(first);
});

describe("configuration", () => {
	const real = {
		SESSION_SECRET: SECRET, APP_URL: "https://webuildopen.example",
		SUPABASE_URL: "https://abc.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
	};

	it("runs the demo only when DEMO_MODE is exactly true", () => {
		expect(readConfig({ DEMO_MODE: "true", SESSION_SECRET: SECRET }).mode).toBe("demo");
		for (const value of ["TRUE", "1", "yes", " true", "", undefined]) {
			expect(readConfig({ ...real, DEMO_MODE: value }).mode).toBe("supabase");
		}
	});

	it("refuses to start without a session secret", () => {
		expect(problems({ DEMO_MODE: "true" })).toContain("SESSION_SECRET");
		expect(problems({ DEMO_MODE: "true", SESSION_SECRET: "court" })).toContain("SESSION_SECRET");
	});

	it("refuses to mix the demo and Supabase, and says why", () => {
		expect(problems({ ...real, DEMO_MODE: "true" })).toContain("DEMO_MODE is true but SUPABASE_URL");
	});

	it("refuses a secret Supabase key, without ever repeating it", () => {
		const message = problems({ ...real, SUPABASE_PUBLISHABLE_KEY: "sb_secret_abcdef" });
		expect(message).toContain("secret key");
		expect(message).not.toContain("abcdef");
	});

	it("needs every variable in real mode", () => {
		expect(problems({ SESSION_SECRET: SECRET }).split("\n")).toHaveLength(3);
	});
});

describe("session cookie", () => {
	const requestWith = (cookie?: string) =>
		new Request("https://site.example/fr", cookie ? { headers: { Cookie: cookie } } : {});

	it("reads back what it signed, and nothing else", async () => {
		const sealed = await seal({ a: 1 }, SECRET);
		expect(await unseal(sealed, SECRET)).toEqual({ a: 1 });
		expect(await unseal(sealed, "b".repeat(40))).toBeNull();
		expect(await unseal(`${sealed.slice(0, 6)}x${sealed.slice(7)}`, SECRET)).toBeNull();
		expect(await unseal("n’importe quoi", SECRET)).toBeNull();
	});

	it("is HttpOnly, Secure and SameSite", async () => {
		const session = await Session.open(requestWith(), SECRET);
		session.setFlash("reset");
		const cookie = await session.commit();
		expect(cookie).toMatch(/^wbo_session=/);
		for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) expect(cookie).toContain(attribute);
	});

	it("sends no cookie to someone who only reads", async () => {
		const session = await Session.open(requestWith(), SECRET);
		expect(session.takeFlash()).toBeNull();
		expect(await session.commit()).toBeNull();
	});

	it("shows a confirmation once", async () => {
		const first = await Session.open(requestWith(), SECRET);
		first.setFlash("replied");
		const second = await Session.open(requestWith((await first.commit())?.split(";")[0]), SECRET);
		expect(second.takeFlash()).toBe("replied");
		const third = await Session.open(requestWith((await second.commit())?.split(";")[0]), SECRET);
		expect(third.takeFlash()).toBeNull();
	});

	it("accepts only its own form token", async () => {
		const session = await Session.open(requestWith(), SECRET);
		expect(session.matchesCsrfToken("")).toBe(false);
		const token = session.csrfToken();
		expect(session.matchesCsrfToken(token)).toBe(true);
		expect(session.matchesCsrfToken(token.replace(/^./, "z"))).toBe(false);
		expect(session.matchesCsrfToken(null)).toBe(false);
	});

	it("never grows beyond what a browser keeps", async () => {
		const session = await Session.open(requestWith(), SECRET);
		// Random text hardly compresses: the worst case.
		const noise = () => Array.from({ length: 7 }, () => crypto.randomUUID()).join("");
		const messages = Array.from({ length: 30 }, (_, index) => ({
			item: "racines", lang: "fr" as const, text: noise(), by: "ruth" as const, at: 1_798_400_000 + index,
		}));
		await expect(session.setDemo({ ...emptyDemoState(), messages })).rejects.toThrow("error.demo.full");
		expect(session.demo.messages).toEqual([]);
	});

	it("expires a draft separately from the session and invalidates forms on account change", async () => {
		const session = await Session.open(requestWith(), SECRET);
		const token = session.csrfToken();
		const id = await session.saveDraft({ title: "Notebook" });
		expect(session.draftCookie).toContain("HttpOnly; SameSite=Lax; Secure; Max-Age=1800");
		const cookie = session.draftCookie?.split(";")[0];
		const next = await Session.open(requestWith(cookie), SECRET);
		expect(next.draft(id)).toEqual({ title: "Notebook" });
		expect(next.draft("another")).toBeNull();
		session.changeAccount();
		expect(session.matchesCsrfToken(token)).toBe(false);
		vi.useFakeTimers({ toFake: ["Date"] });
		try {
			vi.setSystemTime(Date.now() + 31 * 60_000);
			const expired = await Session.open(requestWith(cookie), SECRET);
			expect(expired.draft(id)).toBeNull();
			expect(expired.draftCookie).toContain("Max-Age=0");
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("the language of an answer", () => {
	const of = (path: string, headers: Record<string, string> = {}) => requestLang(new Request("https://site.example" + path, { headers }));
	const french = { "Accept-Language": "fr-CA,fr;q=0.9,en;q=0.8" };

	it("is the one the person chose, else the one of their browser, else English", () => {
		expect(of("/atlas", french)).toBe("fr");
		expect(of("/atlas", { "Accept-Language": "de-DE,de;q=0.9" })).toBe("en");
		expect(of("/atlas", { "Accept-Language": "es,fr;q=0.5,en;q=0.4" })).toBe("fr");
		expect(of("/atlas", { ...french, Cookie: `${LANG_COOKIE}=en` })).toBe("en");
		expect(of("/atlas")).toBe("en");
	});

	it("follows the address for whoever declares none, and for what programs read", () => {
		expect(of("/atlas?lang=fr")).toBe("fr");
		expect(of("/atlas?lang=fr", { "Accept-Language": "*" })).toBe("fr");
		expect(of("/atlas?lang=fr", { "Accept-Language": "en-US" })).toBe("en");
		expect(of("/atlas?lang=fr", { "Accept-Language": "en-US", "User-Agent": "Mozilla/5.0 (compatible; bingbot/2.0)" })).toBe("fr");
		expect(of("/atlas.md?lang=fr", { "Accept-Language": "en-US" })).toBe("fr");
		expect(of("/feed.atom?lang=en", french)).toBe("en");
	});
});

describe("requests", () => {
	it("only come back to addresses of this site", () => {
		expect(safeInternalPath("/racines?x=1#reply", "/")).toBe("/racines?x=1#reply");
		for (const bad of [
			"https://evil.example", "//evil.example", "/\\evil.example", "/racines\\..\\x", "/actions/sign-out", "/auth/callback", "/.//elsewhere.example",
			"/racines//../../x\n", "javascript:alert(1)", "france", "/racines/..//elsewhere.example", "/racines/../actions", null, 3,
		]) {
			expect(safeInternalPath(bad, "/"), String(bad)).toBe("/");
		}
	});

	it("must come from this site to change anything", () => {
		const post = (headers: Record<string, string>) =>
			isSameOriginRequest(new Request("https://site.example/fr", { method: "POST", headers }));
		expect(post({ Origin: "https://site.example" })).toBe(true);
		expect(post({ Origin: "https://evil.example" })).toBe(false);
		expect(post({ Origin: "null" })).toBe(false);
		expect(post({ "Sec-Fetch-Site": "same-origin" })).toBe(true);
		expect(post({})).toBe(false);
	});

	it("follow the language of the browser, English by default", () => {
		expect(preferredLang("fr-CA,fr;q=0.9,en;q=0.8")).toBe("fr");
		expect(preferredLang("de,en;q=0.7,fr;q=0.3")).toBe("en");
		expect(preferredLang("de")).toBe("en");
		expect(preferredLang(null)).toBe("en");
	});

	it("only allow the exact browser helpers", () => {
		const policy = contentSecurityPolicy({ mode: "demo", sessionSecret: SECRET, appUrl: null });
		expect(policy).toContain("default-src 'none'");
		expect(policy).not.toMatch(/unsafe/);
		expect(policy.split("; ").find(part => part.startsWith("script-src"))).toBe(
			"script-src " + ["copy", "live", "audience", "editor", "paste", "relations", "drafts", "format", "mentions", "tag-picker", "expert-form", "prompt-files"].map((name) =>
				`'sha256-${createHash("sha256").update(readFileSync(["copy", "format", "mentions", "tag-picker", "expert-form", "prompt-files"].includes(name) ? `public/${name}.js` : `app/components/${name}.js`)).digest("base64")}'`,
			).join(" "),
		);
	});
});

describe("contributions", () => {
	const kinds = (text: string) => resolve(text, () => undefined).map((part) => part.kind);

	it("only turn https addresses into links", () => {
		expect(kinds("voir https://example.org/a.")).toEqual(["text", "url", "text"]);
		expect(kinds("voir http://example.org ou javascript:alert(1)")).toEqual(["text"]);
		expect(kinds("<a href=x onclick=y>")).toEqual(["text"]);
	});

	it("show an unknown [[name]] as plain text", () => {
		expect(resolve("avec [[Inconnu]]", () => undefined)).toContainEqual({ kind: "text", text: "Inconnu" });
	});
});

describe("import", () => {
	it("answers with a prepared example in the demo", async () => {
		const importer = createDemoImporter("fr");
		expect(await importer.read("https://github.com/a/old-map_reader")).toMatchObject({
			title: "Old map reader", type: "project", license: null, isExample: true,
		});
		expect(await importer.read("https://huggingface.co/datasets/a/old-names")).toMatchObject({ type: "data" });
		expect(await importer.read("https://example.org/a/b")).toBeNull();
	});

	it("only ever calls GitHub and Hugging Face", async () => {
		const calls: string[] = [];
		const fetcher = async (input: RequestInfo | URL) => {
			calls.push(String(input));
			return Response.json({ description: "Reads old maps", license: { spdx_id: "MIT" } });
		};
		const importer = createLiveImporter(fetcher as typeof fetch);
		expect(await importer.read("https://github.com/a/b")).toMatchObject({ summary: "Reads old maps", license: "MIT" });
		expect(await importer.read("https://169.254.169.254/latest/meta-data")).toBeNull();
		expect(calls).toEqual(["https://api.github.com/repos/a/b"]);
	});

	it("follows a GitHub transfer and completes missing data from the licence and README", async () => {
		const requests: string[] = [];
		const importer = createLiveImporter((async (input, init) => {
			const url = String(input);
			requests.push(url);
			expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer gho_test");
			if (url.endsWith("/repos/a/b")) return Response.redirect("https://api.github.com/repositories/123", 301);
			if (url.endsWith("/license")) return Response.json({ license: { spdx_id: "Apache-2.0" } });
			if (url.endsWith("/readme")) return new Response("# Atlas\n\n[![Badge](url)](target)\n\nExplore **geological maps** in a browser.");
			return Response.json({ private: false, name: "Atlas", owner: { login: "maps", type: "Organization" },
				language: "Rust", topics: ["maps"], homepage: "maps.example.org", license: { spdx_id: "NOASSERTION" } });
		}) as typeof fetch, "gho_test");
		expect(await importer.read("https://github.com/a/b")).toMatchObject({
			owner: "maps", organization: true, title: "Atlas", url: "https://github.com/maps/Atlas",
			summary: "Explore geological maps in a browser.", license: "Apache-2.0", language: "Rust",
			homepage: "https://maps.example.org/", topics: ["maps"],
		});
		expect(requests).toHaveLength(4);
	});

	it("does not prefill from private repositories or forward a token to another host", async () => {
		const calls: string[] = [];
		const auth: boolean[] = [];
		const importer = createLiveImporter((async (url, init) => {
			calls.push(String(url));
			auth.push(new Headers(init?.headers).has("Authorization"));
			if (String(url).includes("huggingface")) {
				return Response.json({ cardData: { license: "MIT" } });
			}
			if (String(url).endsWith("/moved")) return Response.redirect("https://example.org/repositories/3", 301);
			return Response.json({ private: true, description: "Hidden", license: { spdx_id: "MIT" } });
		}) as typeof fetch, "gho_test");
		for (const name of ["private", "moved"]) {
			expect(await importer.read("https://github.com/a/" + name)).toMatchObject({ summary: "", license: null });
		}
		expect(await importer.read("https://huggingface.co/a/b")).toMatchObject({ license: "MIT" });
		expect(calls).toHaveLength(3);
		expect(auth).toEqual([true, true, false]);
	});

	it("uses public About data when the API is unavailable, with no token on the page", async () => {
		const sidebarAbout = {
			ownerLogin: "maps", repoName: "atlas", isOrg: true, description: "Public map of trails",
			repo: { isPrivate: false, license: { spdxId: "MIT" } }, topics: [{ name: "maps" }],
		};
		const asked: (string | null)[] = [];
		const importer = createLiveImporter(async (url, options) => {
			asked.push(new Headers(options?.headers).get("Authorization"));
			if (String(url).startsWith("https://api.github.com/")) return new Response(null, { status: 403 });
			const json = JSON.stringify({ payload: { sidebarAbout } });
			return new Response(`<script type="application/json" data-target="react-app.embeddedData">${json}</script>`);
		}, "gho_test");
		expect(await importer.read("https://github.com/maps/atlas")).toMatchObject({
			summary: "Public map of trails", owner: "maps", organization: true, license: "MIT", topics: ["maps"],
		});
		expect(asked).toEqual(["Bearer gho_test", null]);
		sidebarAbout.repo.isPrivate = true;
		expect(await importer.read("https://github.com/maps/atlas")).toMatchObject({ summary: "", license: null });
	});

	it("keeps a vague licence unknown, and survives a failure", async () => {
		const vague = createLiveImporter((async () => Response.json({ license: { spdx_id: "NOASSERTION" } })) as unknown as typeof fetch);
		expect((await vague.read("https://github.com/a/b"))?.license).toBeNull();
		const down = createLiveImporter((async () => {
			throw new Error("down");
		}) as unknown as typeof fetch);
		expect(await down.read("https://github.com/a/b")).toMatchObject({ title: "B", summary: "" });
	});
});
