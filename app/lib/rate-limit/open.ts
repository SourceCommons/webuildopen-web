import type { RateLimiter } from "./types";

/**
 * Lets everything through. In the demo, the cookie already caps what a visitor
 * can add, and nothing is shared. In real mode the database refuses bursts; a
 * Cloudflare rate limiting binding can take this place without touching pages.
 */
export const openRateLimiter: RateLimiter = {
	async allow() {
		return true;
	},
};
