const fold = text => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
	.replaceAll("œ", "oe").replaceAll("æ", "ae").replaceAll("ß", "ss").replaceAll("ø", "o").replaceAll("ł", "l")
	.replace(/[’‘`´]/g, "'").trim();
const words = value => " " + fold(value).replace(/[^a-z0-9]+/g, " ") + " ";
// Enhance the native multi-select after local drafts have been restored.
for (const field of document.querySelectorAll("[data-tags]")) {
	const select = field.querySelector("select");
	const input = field.querySelector("input[role=combobox]");
	const list = field.querySelector("[role=listbox]");
	const status = field.querySelector("[role=status]");
	const chips = field.querySelector(".selected-tags");
	const max = Number(field.dataset.tags);
	const form = select.form;
	const data = form.elements.tagData;
	const options = [...select.options];
	const local = new Set(options.filter(option => !option.dataset.extra).map(option => option.value));
	const extras = new Map();
	let pending, timer, automatic;
	let editable = field.dataset.suggest && !select.dataset.restored;
	function addOption(tag) {
		if (options.some(option => option.value === tag.id)) return;
		const option = new Option(tag.name + (tag.fr !== tag.name ? " · " + tag.fr : ""), tag.id);
		option.dataset.name = tag.name;
		option.dataset.terms = [tag.name, tag.fr, ...tag.aliases ?? []].map(fold).join("|");
		select.add(option);
		options.push(option);
	}
	let results = [];
	let active = -1;
	function close() {
		clearTimeout(timer);
		pending?.abort();
		list.hidden = true;
		input.setAttribute("aria-expanded", "false");
		input.removeAttribute("aria-activedescendant");
		active = -1;
	}
	function highlight(index, scroll = true) {
		active = index;
		for (const [i, row] of [...list.children].entries()) row.setAttribute("aria-selected", i === active);
		const row = list.children[active];
		if (row) {
			input.setAttribute("aria-activedescendant", row.id);
			if (scroll) row.scrollIntoView({ block: "nearest" });
		}
	}
	function change(option, selected) {
		editable = false;
		option.selected = selected;
		data.value = JSON.stringify([...select.selectedOptions].flatMap(o => extras.get(o.value) ?? []));
		select.dispatchEvent(new Event("change", { bubbles: true }));
		input.value = "";
		render();
		input.focus();
		close();
	}
	function search() {
		close();
		if (input.readOnly) return;
		const term = fold(input.value);
		const rank = option => Math.min(...option.dataset.terms.split("|").map(value =>
			value === term ? 0 : value.startsWith(term) ? 1 : value.includes(" " + term) ? 2 : value.includes(term) ? 3 : 4));
		const nearby = options.filter(option => !option.selected && local.has(option.value) && rank(option) < 4)
			.toSorted((a, b) => rank(a) - rank(b));
		const remote = term.length >= 2;
		show(nearby, remote ? field.dataset.wait : "");
		if (!remote) return;
		timer = setTimeout(async () => {
			pending = new AbortController();
			const { signal } = pending;
			try {
				const response = await fetch(field.dataset.source + "?q=" + encodeURIComponent(input.value.trim()), { signal });
				if (!response.ok) throw new Error();
				const rows = await response.json();
				if (signal.aborted || document.activeElement !== input) return;
				const matches = [];
				for (const tag of rows) {
					addOption(tag);
					const option = options.find(one => one.value === tag.id);
					option.dataset.description = tag.description || "";
					if (!local.has(tag.id)) extras.set(tag.id, tag);
					if (!option.selected) matches.push(option);
				}
				show([...new Set([...nearby.filter(o => rank(o) === 0), ...matches, ...nearby])], "");
			} catch {
				if (!signal.aborted) status.textContent = field.dataset.retry;
			}
		}, 280);
	}
	function show(found, note) {
		const previous = results[active];
		results = found;
		list.replaceChildren();
		status.textContent = note || (results.length ? "" : field.dataset.none);
		if (!results.length) {
			list.hidden = true;
			input.setAttribute("aria-expanded", "false");
			return;
		}
		for (const option of results) {
			const row = document.createElement("div");
			row.setAttribute("role", "option");
			row.id = "tag-" + option.value;
			const label = document.createElement("span");
			label.textContent = option.textContent;
			if (option.dataset.description) {
				const hint = document.createElement("small");
				hint.textContent = option.dataset.description;
				label.append(hint);
			}
			row.append(label);
			row.addEventListener("mousedown", event => event.preventDefault());
			row.addEventListener("click", () => change(option, true));
			list.append(row);
		}
		const rect = input.getBoundingClientRect();
		const bottom = (window.visualViewport?.height ?? window.innerHeight) - rect.bottom;
		input.parentElement.classList.toggle("above", bottom < 220 && rect.top > bottom);
		list.hidden = false;
		list.scrollTop = 0;
		input.setAttribute("aria-expanded", "true");
		if (input.value.trim()) highlight(Math.max(0, results.indexOf(previous)), false);
	}
	function render() {
		chips.replaceChildren();
		const taken = new Set();
		for (const option of select.selectedOptions) {
			const button = document.createElement("button");
			button.type = "button";
			// Same palette and collision rule as labelColours.
			let colour = [...option.value].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) % 9973, 7) % 10;
			while (taken.has(colour)) colour = (colour + 1) % 10;
			taken.add(colour);
			button.className = "label label-" + colour;
			const label = document.createElement("span");
			label.textContent = option.dataset.name;
			const cross = document.createElement("span");
			cross.setAttribute("aria-hidden", "true");
			cross.textContent = " ×";
			label.append(cross);
			button.append(label);
			button.setAttribute("aria-label", field.dataset.remove.replace("{name}", option.dataset.name));
			button.addEventListener("click", () => change(option, false));
			chips.append(button);
		}
		resetStatus();
	}
	function resetStatus() {
		const count = chips.childElementCount;
		input.readOnly = count >= max;
		input.placeholder = input.readOnly ? "" : field.dataset.placeholder;
		status.textContent = input.readOnly ? field.dataset.full : count + " / " + max;
	}
	// User changes always win, including removing every suggestion.
	let topics = field.dataset.topics || "";
	function prefill() {
		if (!editable) return;
		const source = words([topics, form.elements.title?.value, form.elements.summary?.value].join(" "));
		// Earlier mentions (repository subjects, then title) and more specific phrases win.
		const matches = [];
		for (const option of options) {
			if (!local.has(option.value)) continue;
			for (const term of option.dataset.terms.split("|")) {
				const phrase = words(term);
				const index = source.indexOf(phrase);
				if (term.length >= 3 && phrase.trim() && index >= 0) matches.push({ option, index, phrase });
			}
		}
		const chosen = new Set();
		for (const { option, phrase } of matches.toSorted((a, b) => a.index - b.index || b.phrase.length - a.phrase.length)) {
			if (chosen.size === max) break;
			if (![...chosen].some(one => one.dataset.terms.split("|").some(term => words(term).includes(phrase)))) chosen.add(option);
		}
		for (const option of options) option.selected = chosen.has(option);
		render();
		if (document.activeElement === input) search();
		select.dispatchEvent(new Event("change", { bubbles: true }));
	}
	if (editable) {
		for (const control of [form.elements.title, form.elements.summary]) control?.addEventListener("input", () => {
			clearTimeout(automatic);
			automatic = setTimeout(prefill, 350);
		});
		form.addEventListener("repository-topics", event => {
			topics = event.detail.join(" ");
			prefill();
		});
		if (topics || form.elements.summary?.value || form.elements.title?.value) prefill();
	}
	let saved;
	try { saved = JSON.parse(data.value); } catch { saved = []; }
	for (const tag of Array.isArray(saved) ? saved : []) {
		extras.set(tag.id, tag);
		addOption(tag);
	}
	if (select.dataset.restored) {
		const restored = JSON.parse(select.dataset.restored);
		for (const option of options) option.selected = restored.includes(option.value);
	}
	select.hidden = true;
	field.querySelector("label").htmlFor = input.id;
	field.querySelector(".tag-control").hidden = false;
	render();
	input.addEventListener("input", search);
	input.addEventListener("click", search);
	input.addEventListener("focus", () => {
		if (!input.readOnly && !input.value) resetStatus();
	});
	input.addEventListener("blur", () => {
		close();
		input.value = "";
		resetStatus();
	});
	input.addEventListener("keydown", event => {
		if (event.isComposing) return;
		if (event.key === "Escape") {
			close();
			input.value = "";
			render();
		} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			if (list.hidden) search();
			if (!list.hidden) highlight(event.key === "ArrowDown" ? (active + 1) % results.length : active <= 0 ? results.length - 1 : active - 1);
		} else if (event.key === "Enter") {
			event.preventDefault();
			if (!list.hidden && results[active]) change(results[active], true);
		} else if (event.key === "Backspace" && !input.value && chips.lastChild) {
			event.preventDefault();
			chips.lastChild.focus();
		}
	});
}
