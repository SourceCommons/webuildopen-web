import { afterEach, expect, it, vi } from "vitest";
import { receiveDraft } from "../../workers/agent-drafts";
import { draftContent } from "~/lib/http/agent-drafts";

const config = { mode: "supabase", appUrl: null, sessionSecret: "", supabaseUrl: "https://example.org",
	supabaseKey: "public", signInWithX: false } as const;
const input = { ownerNetwork: "github", ownerHandle: "@Town-Maps", kind: "resource", type: "data", title: "Roads", summary: "A street map.", lang: "en", url: "https://example.org" };
const token = "a".repeat(64);
const send = (item: object, key = token) => {
	const body = JSON.stringify(item);
	return receiveDraft(new Request("https://example.org/api/drafts", {
		method: "POST", body, headers: { Authorization: "Bearer " + key, Cookie: "private=1",
			"Content-Type": "application/json", "Content-Length": String(new TextEncoder().encode(body).length) },
	}), config);
};
afterEach(() => vi.unstubAllGlobals());

it("refuses unsupported, unsafe or incomplete pages and publication flags", async () => {
	vi.stubGlobal("fetch", vi.fn());
	for (const change of [{ ownerHandle: undefined }, { ownerNetwork: undefined }, { ownerNetwork: "email" },
		{ ownerHandle: "bad--handle" }, { ownerNetwork: "x", ownerHandle: "a-b" }, { kind: "person" }, { url: "javascript:alert(1)" }, { title: "" }, { type: "standard" },
		{ kind: "request" }, { publish: true }, { recipient: "another" }, { summary: "x".repeat(321) }]) {
		expect((await send({ ...input, ...change })).status).toBe(400);
	}
	expect((await send(input, "bad")).status).toBe(401);
	expect(fetch).not.toHaveBeenCalled();
});

it("uses only the submission RPC with the public key", async () => {
	vi.stubGlobal("fetch", vi.fn(async (url, options) => {
		expect(String(url)).toBe("https://example.org/rest/v1/rpc/submit_agent_draft");
		const headers = new Headers(options.headers);
		expect(headers.get("Cookie")).toBeNull();
		expect(headers.get("Authorization")).toBe("Bearer public");
		const payload = JSON.parse(options.body);
		expect(payload.draft).toMatchObject({ ownerNetwork: "github", ownerHandle: "town-maps" });
		expect(payload.token).toBe(token);
		expect(draftContent.parse(payload.draft).url).toBe("https://example.org/");
		return Response.json("received");
	}));
	expect(await (await send(input)).json()).toEqual({ id: "received", status: "draft" });
});

it("only accepts an optional sourced WebP, with no remote fetch", async () => {
	const image = { source: "https://example.org/map.png", webp: "UklGRi4AAABXRUJQVlA4TCEAAAAvz8JZAAdQrIqUuf8BAEX6/58i+p/63//+97///e//SgEA" };
	vi.stubGlobal("fetch", vi.fn(async (_, options) => {
		expect(JSON.parse(options.body).draft.image).toEqual(image);
		return Response.json("received");
	}));
	for (const bad of [{ ...image, source: "file:///map" }, { webp: image.webp }, { ...image, webp: "abcd" }]) {
		expect((await send({ ...input, image: bad })).status).toBe(400);
	}
	expect((await send({ ...input, image })).status).toBe(201);
	expect(fetch).toHaveBeenCalledTimes(1);
});
