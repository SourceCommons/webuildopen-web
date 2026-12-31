import type { MessageKey } from "~/lib/i18n/messages";

/** A refusal we can explain to the person. The key names an interface text. */
export class DomainError extends Error {
	readonly key: MessageKey;
	readonly params: Record<string, string | number>;

	constructor(key: MessageKey, params: Record<string, string | number> = {}) {
		super(key);
		this.name = "DomainError";
		this.key = key;
		this.params = params;
	}
}
