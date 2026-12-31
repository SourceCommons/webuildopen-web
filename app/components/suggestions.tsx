import type { ItemRef } from "~/lib/views/present";
import { useTexts } from "./shell";
import editor from "./editor.js?raw";

/** A regular select without scripts. The search keeps the submitted id and the same permissions. */
export function ProjectField({ id, projects, value, optional }: {
	id: string; projects: ItemRef[]; value?: string; optional?: boolean;
}) {
	const { t } = useTexts();
	const titles = new Set<string>();
	const repeated = new Set<string>();
	for (const { title } of projects) {
		if (titles.has(title)) repeated.add(title);
		titles.add(title);
	}
	return (
		<div className="suggestions">
			<select id={id} name="project" defaultValue={value ?? ""} required={!optional}
				data-search={t("add.project.search")} data-invalid={t("add.project.invalid")}>
				<option value="">{t(optional ? "add.missing.no_project" : "add.project.search")}</option>
				{projects.map(project => <option key={project.id} value={project.id}>
					{repeated.has(project.title) ? `${project.title} (${project.href})` : project.title}
				</option>)}
			</select>
		</div>
	);
}

export function EditorScript() {
	return <script dangerouslySetInnerHTML={{ __html: editor }} />;
}
