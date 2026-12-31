/** A public repository of the signed-in person, with what GitHub says about it. */
export interface OwnRepository {
	/** "owner/name". */
	name: string;
	url: string;
	description: string;
	license: string | null;
	pushedAt?: string;
	organization?: boolean;
	language?: string;
	topics?: string[];
}

export interface OwnRepositories {
	/**
	 * Latest work first. Empty without a GitHub account, or when GitHub does not answer.
	 * Unless asked to refresh, the list kept is good enough.
	 */
	list(refresh: boolean): Promise<OwnRepository[]>;
}
