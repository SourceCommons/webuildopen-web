import { afterEach, describe, expect, it, vi } from "vitest";
import { collect } from "../../workers/audience";
import { readConfig } from "../../app/lib/config";

const destination = { token: "phc_example", host: "https://posthog.invalid" };
const visitor = crypto.randomUUID();
const origin = "https://example.org";
const packet = {
	page: "search", lang: "fr", signed_in: false, device: "Desktop",
	events: ["$pageview", "search_results_viewed"], results: "none", session: "019c6e27-e55b-73d1-87d8-4e01f1f75043",
};
function request(fields = {}, consent: string = visitor + "." + (Date.now() + 60000), source = origin) {
	const body = JSON.stringify({ ...packet, ...fields });
	return new Request(origin + "/actions/audience?q=private", {
		method: "POST", body,
		headers: {
			"Content-Type": "application/json", "Content-Length": String(body.length), Origin: source,
			"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
			Cookie: "wbo_session=private; wbo_audience=" + consent, "CF-Connecting-IP": "192.0.2.1",
		},
	});
}
afterEach(() => vi.unstubAllGlobals());

describe("PostHog", () => {
	it("never enables collection in the demo", () => {
		expect(readConfig({ DEMO_MODE: "true", SESSION_SECRET: "a".repeat(32),
			POSTHOG_HOST: destination.host, POSTHOG_TOKEN: destination.token }).audience).toBeUndefined();
	});
	it("refuses foreign, unapproved, private or unrecognised data", async () => {
		const send = vi.fn<typeof fetch>();
		vi.stubGlobal("fetch", send);
		for (const req of [request({}, "no"), request({}, ""), request({}, undefined, "https://elsewhere.example"), request({}, visitor + ".1"),
			request({ page: "messages" }), request({ query: "secret" }), request({ events: ["$identify"] })]) {
			expect((await collect(req, destination)).status).toBeGreaterThanOrEqual(400);
		}
		expect(send).not.toHaveBeenCalled();
	});
	it("forwards anonymous events without the browser's request details", async () => {
		const send = vi.fn<typeof fetch>().mockResolvedValue(new Response("ok"));
		vi.stubGlobal("fetch", send);
		expect((await collect(request(), destination)).status).toBe(204);
		const [url, init] = send.mock.calls[0]!;
		expect(url).toBe(destination.host + "/batch/");
		expect(init?.redirect).toBe("manual");
		expect(JSON.stringify(init)).not.toMatch(/private|192\.0\.2\.1|Mozilla/);
		const { batch } = JSON.parse(String(init?.body));
		expect(batch).toHaveLength(2);
		expect(batch[0]).toMatchObject({ distinct_id: visitor, event: "$pageview", properties: {
			$session_id: packet.session, $process_person_profile: false, $geoip_disable: true,
			$current_url: origin + "/fr/search", results: "none",
		} });
	});
});
