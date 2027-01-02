import type { ItemRef } from "~/lib/views/present";
import { useTexts } from "./shell";
import editor from "./editor.js?raw";

/** A regular select without scripts. The search keeps the submitted id and the same permissions. */
export function PageField({ id, pages, value, optional, requests }: {
	id: string; pages: ItemRef[]; value?: string; optional?: boolean;
	/** The pages to pick from are requests. They are projects otherwise. */
	requests?: boolean;
}) {
	const { t } = useTexts();
	const search = t(requests ? "build.search" : "add.project.search");
	const titles = new Set<string>();
	const repeated = new Set<string>();
	for (const { title } of pages) {
		if (titles.has(title)) repeated.add(title);
		titles.add(title);
	}
	return (
		<div className="suggestions">
			<select id={id} name={requests ? "request" : "project"} defaultValue={value ?? ""} required={!optional}
				data-search={search} data-invalid={t(requests ? "build.invalid" : "add.project.invalid")}>
				<option value="">{optional ? t("add.missing.no_project") : search}</option>
				{pages.map(page => <option key={page.id} value={page.id}>
					{repeated.has(page.title) ? `${page.title} (${page.href})` : page.title}
				</option>)}
			</select>
		</div>
	);
}

export function EditorScript() {
	return <script dangerouslySetInnerHTML={{ __html: editor }} />;
}
