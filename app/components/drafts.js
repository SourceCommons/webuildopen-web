// One private working copy per kind of page or discussion. Only editorial fields
// travel between languages. Never replay CSRF, permissions or domain consent.
(() => {
	const { writer, finished } = document.body.dataset;
	const lifetime = 30 * 60 * 1000;
	const fields = new Set(["title", "summary", "body", "already", "todo", "url", "type", "spaces", "tagData", "tags", "picked", "project", "maintain", "license", "lang", "text", "imageKey", "importedFields", "forRequest"]);
	const source = new URLSearchParams([...new URLSearchParams(location.search)].filter(([name]) =>
		(fields.has(name) && name !== "lang") || ["address", "community", "communities", "space"].includes(name)));
	source.sort();

	for (const form of document.querySelectorAll("form[data-write]")) {
		const item = form.closest("[data-item]")?.dataset.item;
		const id = form.dataset.write + (item ? ":" + item : "");
		const key = "wbo-write:" + id;
		const server = form.elements.draft?.value || (form.dataset.saved && new URLSearchParams(location.search).get("draft"));
		const controls = Array.from(form.elements).filter(el => fields.has(el.name));
		const project = form.querySelector("select[data-search]");
		const search = project?.hidden && form.querySelector("#project");
		const erase = form.querySelector("[data-erase]");
		const image = form.elements.imageKey;
		let timer;
		function save() {
			try {
				const values = {};
				for (const el of controls) {
					if (el.type === "checkbox") {
						const selected = values[el.name] ??= [];
						if (el.checked) selected.push(el.dataset.space || el.value);
					} else if (el.multiple) values[el.name] = Array.from(el.selectedOptions, option => option.value);
					else values[el.name] = el.value;
				}
				if (search) values.query = search.value;
				if (!server && !values.query && !controls.some(el => el.type === "checkbox" ? el.checked :
					el.name === "tagData" ? false : el.multiple ? el.selectedIndex >= 0 : el.tagName === "SELECT" ? el.selectedIndex > 0 : el.value)) {
					localStorage.removeItem(key);
					if (erase) erase.hidden = true;
					return;
				}
				const expires = Date.now() + lifetime;
				const saved = JSON.stringify({ writer, server, values, expires, source: source.toString() });
				localStorage.setItem(key, saved);
				if (image?.value) localStorage.setItem("wbo-draft-image:" + image.value, String(expires));
				clearTimeout(timer);
				timer = setTimeout(() => {
					if (localStorage.getItem(key) !== saved) return;
					localStorage.removeItem(key);
					if (image?.value) indexedDB.deleteDatabase("wbo-draft-image:" + image.value);
				}, lifetime);
			} catch {
				// A blocked browser store must not prevent an ordinary form submission.
			}
		}
		form.addEventListener("input", event => {
			if (event.target.type !== "file") save();
		});
		form.addEventListener("change", save);
		erase?.addEventListener("click", () => {
			if (image?.value) form.querySelector("[data-clear-image]").click();
			localStorage.removeItem(key);
			location.replace(form.dataset.blank);
		});
		if (finished === id || finished === "*" || form.dataset.returned || form.querySelector(".error")) continue;
		let record;
		try { record = JSON.parse(localStorage.getItem(key)); } catch { continue; }
		if (!record || (record.writer && record.writer !== writer) || (server && record.server !== server) || record.expires <= Date.now()) continue;
		// Never replace a deliberate prefill from a search or a shared link.
		if (!item && !server && source.size && record.source !== source.toString()) continue;
		for (const el of controls) {
			const value = record.values[el.name];
			if (el.type === "checkbox") el.checked = Array.isArray(value) && value.includes(el.dataset.space || el.value);
			else if (el.multiple && Array.isArray(value)) {
				el.dataset.restored = JSON.stringify(value);
				for (const option of el.options) option.selected = value.includes(option.value);
			} else if (typeof value === "string" && (el.tagName !== "SELECT" || [...el.options].some(o => o.value === value))) el.value = value;
			if (el.value && el.name !== "tagData") {
				const section = el.closest("details.more");
				if (section && (el.name !== "lang" || el.value !== "auto")) section.open = true;
			}
		}
		if (search) {
			if (project.value) search.value = project.selectedOptions[0].label;
			else if (record.values.query) {
				search.value = record.values.query;
				search.setCustomValidity(project.dataset.invalid);
			}
		}
		if (item && !server) {
			const clear = document.createElement("button");
			clear.type = "button";
			clear.className = "as-link";
			clear.dataset.erase = "";
			clear.textContent = form.dataset.discard;
			clear.addEventListener("click", () => {
				form.reset();
				form.elements.text.value = "";
				if (form.elements.solution) form.elements.solution.checked = false;
				localStorage.removeItem(key);
				clear.remove();
				form.elements.text.focus();
			});
			form.append(clear);
		}
		if (form.parentElement.tagName === "DETAILS") form.parentElement.open = true;
		if (erase) erase.hidden = false;
		if (image?.value) form.dispatchEvent(new Event("restore-image"));
		if (form.elements.importedFields && record.values.importedFields === undefined) {
			form.elements.importedFields.value = "legacy";
		}
	}
	// Restore existing writing first, then add the selected project's link.
	const reply = document.querySelector("#reply[data-solution]");
	if (reply) {
		const field = reply.elements.text;
		const solution = reply.dataset.solution;
		if (!field.value.split("\n").includes(solution)) field.value = [field.value, solution].filter(Boolean).join("\n\n");
		field.dispatchEvent(new Event("input", { bubbles: true }));
		field.focus();
		field.setSelectionRange(field.value.length, field.value.length);
		history.replaceState(null, "", location.pathname + "#reply");
	}
})();
