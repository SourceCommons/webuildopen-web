import { z } from "zod";
import { SIGN_IN_METHODS } from "./auth/types";
import { LANGS, RESOURCE_TYPES } from "./domain/types";

/** Only these public sections and actions can cross the Worker boundary. */
export const sections = z.enum([
	"home", "spaces", "space", "list-missing", "list-builds", "list-projects", "list-resources", "list-standards", "list-people",
	"item", "history", "search", "add", "edit", "changes", "about", "roadmap", "privacy", "terms", "sign-in",
]);

const events = z.enum([
	"$pageview", "$pageleave", "search_submitted", "search_results_viewed", "search_result_clicked",
	"editor_opened", "publication_submitted", "item_published", "existing_item_chosen", "item_edited",
	"sign_in_started", "sign_in_completed", "sign_in_failed", "sign_in_cancelled", "form_error_shown",
	"request_supported", "request_fulfilled", "public_reply_posted", "link_added", "use_confirmed",
	"reaction_saved", "reaction_removed", "reaction_failed", "outbound_link_clicked", "assistant_prompt_copied",
]);

// No free text, destinations, raw referrers, query strings, account or content IDs.
export const measurement = z.strictObject({
	events: z.array(events).min(1).max(5),
	session: z.uuidv7(),
	page: sections,
	lang: z.enum(LANGS),
	signed_in: z.boolean(),
	kind: z.enum(["missing", "build", "project", "resource", "standard", "profile"]).optional(),
	resource_type: z.enum(RESOURCE_TYPES).optional(),
	results: z.enum(["none", "one", "many"]).optional(),
	channel: z.enum(["direct", "search", "social", "github", "referral", "internal"]).optional(),
	device: z.enum(["Mobile", "Tablet", "Desktop"]),
	method: z.enum(SIGN_IN_METHODS).optional(),
	duration: z.number().nonnegative().max(86400).optional(),
	load_ms: z.int().min(0).max(600000).optional(),
});
