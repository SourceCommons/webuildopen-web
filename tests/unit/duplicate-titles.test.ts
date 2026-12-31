import { createClient } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import { createSupabaseRepository } from "~/lib/repository/supabase";

it("checks later pages of titles even when no whole word matches", async () => {
	const id = "00000000-0000-0000-0000-000000000001";
	const requests: URL[] = [];
	const client = createClient("https://example.org", "test", {
		global: { fetch: async input => {
			const url = new URL(String(input));
			requests.push(url);
			if (url.pathname.endsWith("/item_cards")) return Response.json([]);
			const first = requests.length === 1;
			return Response.json([{ id, title: first ? "Other" : "23456" }], {
				headers: { "Content-Range": first ? "0-0/2" : "1-1/2" },
			});
		} },
	});
	const repository = createSupabaseRepository(client, null, async () => "");
	await repository.duplicateItems("123456", ["project"]);
	expect(requests.map(url => url.pathname)).toEqual(["/rest/v1/item_texts", "/rest/v1/item_texts", "/rest/v1/item_cards"]);
	expect(requests[0]?.searchParams.get("provenance")).toBe("neq.pending");
	expect(requests[0]?.searchParams.get("items.type")).toBe("in.(project)");
	expect(requests[1]?.searchParams.get("offset")).toBe("1");
	expect(requests[2]?.searchParams.get("id")).toBe(`in.(${id})`);
});
