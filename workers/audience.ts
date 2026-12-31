import { isbot } from "isbot";
import { z } from "zod";
import { measurement } from "../app/lib/audience";
import { readCookie } from "../app/lib/session/cookies";

export interface Destination {
	host: string;
	token: string;
}

const empty = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** Called before authentication. Never forward the browser's headers, cookies or IP. */
export async function collect(request: Request, destination: Destination): Promise<Response> {
	const origin = new URL(request.url).origin;
	if (request.method !== "POST" || request.headers.get("Origin") !== origin) return empty(403);
	const [visitor, until] = (readCookie(request.headers.get("Cookie"), "wbo_audience") ?? "").split(".");
	if (!until || !(Number(until) > Date.now())) return empty(403);
	if (!visitor || !z.uuidv4().safeParse(visitor).success) return empty(403);
	if (isbot(request.headers.get("User-Agent") ?? "")) return empty(204);
	if (request.headers.get("Content-Type") !== "application/json") return empty(415);
	const size = Number(request.headers.get("Content-Length"));
	if (!size || size > 2048) return empty(413);
	const parsed = measurement.safeParse(await request.json().catch(() => null));
	if (!parsed.success) return empty(400);
	const { events, session, device, duration, ...fields } = parsed.data;
	const path = "/" + fields.lang + "/" + fields.page;
	const batch = events.map((event, index) => ({
		event, distinct_id: visitor,
		timestamp: new Date(Date.now() - events.length + index).toISOString(),
		properties: {
			...fields, $session_id: session, $device_type: device,
			$host: new URL(origin).hostname, $pathname: path, $current_url: origin + path,
			$process_person_profile: false, $geoip_disable: true, $ip: null,
			...(event === "$pageleave" && { $prev_pageview_duration: duration }),
		},
	}));
	try {
		const response = await fetch(destination.host + "/batch/", {
			// Workers supports manual redirects. A 3xx fails the response.ok check below.
			method: "POST", redirect: "manual", signal: AbortSignal.timeout(4000),
			headers: {
				"Content-Type": "application/json",
				"CF-Connecting-IP": "0.0.0.0", "X-Forwarded-For": "0.0.0.0", "X-Real-IP": "0.0.0.0",
			},
			body: JSON.stringify({ api_key: destination.token, batch }),
		});
		if (response.ok) return empty(204);
		console.error("PostHog refused a batch", response.status);
	} catch {
		console.error("PostHog unavailable");
	}
	return empty(502);
}
