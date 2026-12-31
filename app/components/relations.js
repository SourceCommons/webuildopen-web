(() => {
	const root = document.currentScript.parentElement;
	const { dataset: data } = root;
	const input = root.querySelector("#link-query");
	const list = root.querySelector("#related");
	const status = root.querySelector("[role=status]");
	const add = root.querySelector(".selected-page");
	const remove = root.querySelector("details");
	const csrf = add.elements.csrf.value;
	input.setAttribute("role", "combobox");
	input.setAttribute("aria-autocomplete", "list");
	input.setAttribute("aria-controls", list.id);
	let timer, controller, index;

	async function request(fields, signal) {
		const body = new URLSearchParams({ ...fields, csrf, here: data.here });
		const response = await fetch(data.endpoint, { method: "POST", body, signal });
		if (!response.ok) throw new Error();
		return response.json();
	}
	function close() {
		clearTimeout(timer);
		controller?.abort();
		index = -1;
		list.hidden = true;
		input.setAttribute("aria-expanded", "false");
		input.removeAttribute("aria-activedescendant");
	}
	function choose(page) {
		close();
		input.value = page.title;
		add.elements.other.value = page.id;
		const verb = add.elements.choice;
		verb.replaceChildren(...page.choices.map(one => new Option(one.label, one.value)));
		verb.setAttribute("aria-label", page.label);
		const link = add.querySelector("a");
		link.textContent = page.title;
		link.href = page.href;
		if (data.editing) link.target = "_blank";
		add.hidden = !page.choices.length;
		status.textContent = add.hidden ? data.impossible : "";
		if (!add.hidden) verb.focus();
	}
	function option(page, i) {
		const row = document.createElement("div");
		row.textContent = page.title + " ";
		row.id = list.id + "-" + i;
		row.setAttribute("role", "option");
		if (page.tag) {
			const tag = document.createElement("span");
			tag.className = "tag tone-" + page.type;
			tag.textContent = page.tag;
			row.append(tag);
		}
		row.addEventListener("mousedown", event => event.preventDefault());
		row.addEventListener("click", () => choose(page));
		return row;
	}
	async function search() {
		close();
		const query = input.value.trim();
		if (!query) return;
		controller = new AbortController();
		const { signal } = controller;
		try {
			const pages = await request({ intent: "search", query }, signal);
			if (signal.aborted) return;
			status.textContent = pages.length ? "" : data.none;
			list.replaceChildren(...pages.map(option));
			list.hidden = !pages.length;
			input.setAttribute("aria-expanded", String(!list.hidden));
		} catch {
			if (!signal.aborted) status.textContent = data.retry;
		}
	}
	close();
	input.addEventListener("input", () => {
		close();
		status.textContent = "";
		add.hidden = true;
		for (const old of root.querySelectorAll(".proposal")) old.hidden = true;
		timer = setTimeout(search, 180);
	});
	input.addEventListener("blur", () => setTimeout(() => {
		if (document.activeElement !== input) close();
	}, 150));
	input.addEventListener("keydown", event => {
		if (event.isComposing) return;
		if (event.key === "Escape") close();
		if (event.key === "Enter" && !list.hidden) {
			event.preventDefault();
			list.children[Math.max(index, 0)].click();
		}
		if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
		event.preventDefault();
		if (list.hidden) return search();
		list.children[index]?.removeAttribute("aria-selected");
		const count = list.children.length;
		index = event.key === "ArrowDown" ? (index + 1) % count : (index <= 0 ? count : index) - 1;
		const active = list.children[index];
		active.setAttribute("aria-selected", "true");
		input.setAttribute("aria-activedescendant", active.id);
		active.scrollIntoView({ block: "nearest" });
	});

	// On the edit page a navigation would discard the text and file in the other form.
	if (!data.editing) return;
	input.form.querySelector("button").hidden = true;
	input.form.addEventListener("submit", event => {
		event.preventDefault();
		search();
	});
	for (const form of [add, remove.querySelector("form")]) {
		form.addEventListener("submit", async event => {
			event.preventDefault();
			const fields = Object.fromEntries(new FormData(form));
			close();
			const controls = root.querySelectorAll("button, select, #link-query");
			for (const control of controls) control.disabled = true;
			try {
				const result = await request(fields);
				if (result.error) {
					status.textContent = result.error;
					return;
				}
				const select = remove.querySelector("select");
				select.replaceChildren(...result.mine.map(one => new Option(one.sentence, one.id)));
				remove.hidden = !result.mine.length;
				remove.open = false;
				status.textContent = form === add ? data.linked + " " + input.value : data.unlinked;
				if (form === add) {
					add.hidden = true;
					input.value = "";
				}
			} catch {
				status.textContent = data.failed;
			} finally {
				for (const control of controls) control.disabled = false;
				input.focus();
			}
		});
	}
})();
