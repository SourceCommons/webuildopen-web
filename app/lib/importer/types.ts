import type { ItemType } from "../domain/types";

export interface ImportedPage {
	url: string;
	type: ItemType;
	title: string;
	summary: string;
	/** Null when the source does not say: shown as "unknown licence". */
	license: string | null;
	/** True when this is a made-up example, not what the address contains. */
	isExample: boolean;
	owner?: string;
	organization?: boolean;
	homepage?: string | null;
	language?: string | null;
	topics?: string[];
	/** The topics of our own list that this page seems to be about. */
	tags?: string[];
}

export interface Importer {
	/** Null when the address is not a repository we know how to read. */
	read(address: string): Promise<ImportedPage | null>;
}
