export type LimitedAction = "publish" | "message" | "edit" | "link" | "report" | "sign_in";

export interface RateLimiter {
	/** False when this visitor should slow down. */
	allow(visitor: string, action: LimitedAction): Promise<boolean>;
}
