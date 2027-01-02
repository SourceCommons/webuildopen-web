(() => {
	const lang = document.documentElement.lang;
	const fold = text => text.trim().normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase(lang);

	// The same keyboard and touch gestures for a project name or a repository.
	function suggest(input, choices, accept) {
		const list = document.createElement("div");
		list.id = input.id + "-options";
		list.className = "suggested";
		list.hidden = true;
		list.setAttribute("role", "listbox");
		list.setAttribute("aria-label", "Suggestions");
		input.after(list);
		input.setAttribute("role", "combobox");
		input.setAttribute("aria-autocomplete", "list");
		input.setAttribute("aria-controls", list.id);
		let index, matches;
		function close() {
			index = -1;
			list.hidden = true;
			input.setAttribute("aria-expanded", "false");
			input.removeAttribute("aria-activedescendant");
		}
		function show() {
			close();
			const term = fold(input.value);
			const remote = !!input.dataset.endpoint;
			matches = remote ? choices : choices.filter(one => fold(one.label).includes(term) || (input.name === "url" && fold(one.value).includes(term))).slice(0, 6);
			if (!matches.length || (!remote && matches.some(one => one.value === input.value))) return;
			list.replaceChildren(...matches.map((one, i) => {
				const option = document.createElement("div");
				option.textContent = one.label;
				option.id = list.id + "-" + i;
				option.setAttribute("role", "option");
				option.addEventListener("mousedown", event => event.preventDefault());
				option.addEventListener("click", () => choose(one));
				return option;
			}));
			list.hidden = false;
			input.setAttribute("aria-expanded", "true");
		}
		function choose(one) {
			close();
			accept(one);
		}
		close();
		input.addEventListener("input", () => input.value ? show() : close());
		input.addEventListener("blur", () => setTimeout(close, 150));
		input.addEventListener("keydown", event => {
			if (event.key === "Escape" && !list.hidden) {
				event.preventDefault();
				close();
			} else if (event.key === "Enter" && !list.hidden && index >= 0) {
				event.preventDefault();
				choose(matches[index]);
			} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				if (list.hidden) show();
				if (list.hidden) return;
				list.children[index]?.removeAttribute("aria-selected");
				index = event.key === "ArrowDown" ? (index + 1) % matches.length : (index <= 0 ? matches.length : index) - 1;
				const active = list.children[index];
				active.setAttribute("aria-selected", "true");
				input.setAttribute("aria-activedescendant", active.id);
				active.scrollIntoView({ block: "nearest" });
			}
		});
		return show;
	}

	for (const search of document.querySelectorAll(".solution-search")) {
		const options = [];
		const results = search.form.nextElementSibling;
		let pending, debounce;
		search.addEventListener("input", () => {
			clearTimeout(debounce);
			pending?.abort();
			options.length = 0;
			results.replaceChildren();
			const query = search.value.trim();
			if (!query) return;
			debounce = setTimeout(async () => {
				pending = new AbortController();
				const { signal } = pending;
				try {
					const answer = await fetch(search.dataset.endpoint + "?q=" + encodeURIComponent(query), { signal });
					if (!answer.ok) return;
					const projects = await answer.json();
					if (signal.aborted || document.activeElement !== search) return;
					for (const project of projects) {
						const repeated = projects.some(other => other.id !== project.id && other.title === project.title);
						options.push({ value: project.id, label: project.title + " · " + project.label + (repeated ? " (" + project.href + ")" : "") });
					}
					if (!options.length) results.textContent = search.dataset.none;
					else show();
				} catch { /* The regular search button still works. */ }
			}, 160);
		});
		const show = suggest(search, options, project => {
			location.assign(search.dataset.to.replace("solution=", "solution=" + encodeURIComponent(project.value)));
		});
		search.addEventListener("keydown", event => {
			if (event.key === "Escape") pending?.abort();
		});
	}

	for (const select of document.querySelectorAll("select[data-search]:not([hidden])")) {
		const input = document.createElement("input");
		input.type = "search";
		input.autocomplete = "off";
		input.placeholder = select.dataset.search;
		input.value = select.value ? select.selectedOptions[0].label : "";
		input.required = select.required;
		input.id = select.id;
		select.removeAttribute("id");
		select.required = false;
		select.hidden = true;
		select.before(input);
		const choices = [...select.options].filter(one => one.value);
		input.addEventListener("input", () => {
			const found = choices.filter(one => fold(one.label) === fold(input.value));
			select.value = found.length === 1 ? found[0].value : "";
			input.setCustomValidity(input.value && !select.value ? select.dataset.invalid : "");
		});
		suggest(input, choices, one => {
			input.value = one.label;
			select.value = one.value;
			input.setCustomValidity("");
			select.dispatchEvent(new Event("change", { bubbles: true }));
		});
	}

	const field = document.querySelector(".repository-field");
	if (!field) return;
	const input = field.querySelector("#url");
	const form = input.form;
	const status = field.querySelector("#import-status");
	const recent = field.querySelector(".recent-repo");
	// A restored suggestion can be replaced. A hand edit belongs to the writer.
	const origin = form.elements.importedFields;
	const keys = ["title", "summary", "license", "offers", "tags"];
	const boxes = { offers: [...form.querySelectorAll("input[name=offers]")], tags: [...form.querySelectorAll("input[name=tags]")] };
	const automatic = () => keys.filter(key => origin.value.split(",").includes(key));
	form.addEventListener("input", event => {
		if (keys.includes(event.target.name) && origin.value !== "pending") {
			origin.value = automatic().filter(key => key !== event.target.name).join(",");
		}
	});
	const publish = form.querySelector("button[value=check]");
	function busy(value) {
		publish.disabled = value;
		if (value) form.setAttribute("aria-busy", "true");
		else form.removeAttribute("aria-busy");
	}
	let timer, controller;
	const importable = () => /^(?:https:\/\/)?(?:www\.)?(?:github\.com|huggingface\.co|hf\.co)\/[^/\s]+\/[^/\s]+/i.test(input.value.trim());
	function reset() {
		clearTimeout(timer);
		controller?.abort();
		busy(false);
		status.replaceChildren();
		for (const key of automatic()) {
			for (const box of boxes[key] || []) box.checked = false;
			const control = form.elements.namedItem(key);
			if (!control || boxes[key]) continue;
			control.value = "";
			if (key === "summary") control.dispatchEvent(new Event("input"));
		}
		origin.value = importable() ? "pending" : "";
	}
	async function read(legacy = false) {
		if (!importable()) return;
		clearTimeout(timer);
		controller?.abort();
		controller = new AbortController();
		const { signal } = controller;
		busy(true);
		status.textContent = field.dataset.loading;
		try {
			const body = new URLSearchParams({ csrf: form.elements.csrf.value, url: input.value });
			const response = await fetch(field.dataset.endpoint, { method: "POST", body, signal });
			if (!response.ok) throw new Error();
			const page = await response.json();
			if (signal.aborted) return;
			if (!page) throw new Error();
			const filled = new Set(automatic());
			let changed = false;
			for (const key of keys) {
				const control = form.elements.namedItem(key);
				if (!control || boxes[key] || !page[key]) continue;
				if (control.value) {
					if (legacy && control.value === page[key]) filled.add(key);
					continue;
				}
				control.value = page[key];
				changed = true;
				if (key === "summary") control.dispatchEvent(new Event("input"));
				filled.add(key);
				if (key === "license") control.closest("details").open = true;
			}
			const named = { offers: [page.type], tags: page.tags || [] };
			for (const key in boxes) {
				if (boxes[key].some(box => box.checked)) continue;
				for (const box of boxes[key]) box.checked = named[key].includes(box.value);
				filled.add(key);
			}
			origin.value = [...filled].join(",");
			form.dispatchEvent(new Event("change"));
			status.replaceChildren();
			if (page.owner) {
				const owner = document.createElement("a");
				owner.href = "https://github.com/" + encodeURIComponent(page.owner);
				owner.textContent = "@" + page.owner;
				owner.target = "_blank";
				owner.rel = "noopener";
				const icon = document.createElement("img");
				icon.src = "/providers/github.svg";
				icon.alt = "";
				icon.className = "network-icon";
				owner.prepend(icon);
				status.append((page.organization ? field.dataset.org : field.dataset.owner) + " ", owner);
			}
			const extra = [page.language, ...(page.topics || []), page.isExample ? field.dataset.example : !page.summary ? field.dataset.unknown : changed ? field.dataset.filled : ""];
			for (const text of extra.filter(Boolean)) status.append((status.textContent ? " · " : "") + text);
		} catch {
			if (!signal.aborted) status.textContent = field.dataset.unknown;
		} finally {
			if (!signal.aborted) busy(false);
		}
	}
	// The browser draft has been restored by now. For older drafts, only claim
	// fields that still match the repository exactly.
	document.addEventListener("DOMContentLoaded", () => {
		if (origin.value === "pending" || origin.value === "legacy") read(origin.value === "legacy");
	});
	function pick(url) {
		input.value = url;
		reset();
		form.dispatchEvent(new Event("change"));
		read();
	}
	if (recent) {
		recent.hidden = false;
		recent.addEventListener("click", () => pick(recent.dataset.url));
		const choices = [...input.list.options];
		input.removeAttribute("list");
		suggest(input, choices, one => pick(one.value));
	}
	input.addEventListener("input", event => {
		reset();
		if (importable()) {
			busy(true);
			timer = setTimeout(read, event.inputType === "insertFromPaste" ? 0 : 400);
		}
	});
	input.addEventListener("keydown", event => {
		if (event.key === "Enter" && !event.defaultPrevented) {
			event.preventDefault();
			if (importable()) read();
			else form.elements.namedItem("title").focus();
		}
	});
})();
