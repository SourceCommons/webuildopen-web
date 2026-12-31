import { t } from "../i18n/messages";
import type { Lang } from "../domain/types";
import { parseRepositoryAddress, readableName } from "./addresses";
import type { Importer } from "./types";

/** Recognises the address and answers with a prepared example. No network call. */
export function createDemoImporter(lang: Lang): Importer {
	return {
		async read(address) {
			const repository = parseRepositoryAddress(address);
			if (!repository) return null;
			return {
				url: repository.url,
				type: repository.type,
				title: readableName(repository.name),
				summary: t(lang, "import.example_summary"),
				license: null,
				isExample: true,
			};
		},
	};
}
