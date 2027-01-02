(() => {
	const labels = JSON.parse(document.currentScript.dataset.labels);
	const endpoint = "/actions/mentions?q=";
	const doc = document;
	const create = (tag, text) => {
		const node = doc.createElement(tag);
		if (text) node.textContent = text;
		return node;
	};

	for (const details of document.querySelectorAll(".mention-list details")) {
		if (!window.HTMLDialogElement) break;
		const trigger = details.querySelector("summary");
		trigger.setAttribute("aria-haspopup", "dialog");
		trigger.addEventListener("click", event => {
			event.preventDefault();
			const section = details.parentElement;
			const dialog = create("dialog");
			dialog.className = "mention-list mention-dialog";
			const heading = section.querySelector("h2").cloneNode(true);
			heading.id = "mentions-title";
			dialog.setAttribute("aria-labelledby", heading.id);
			const dismiss = create("button", "×");
			dismiss.setAttribute("aria-label", details.dataset.close);
			dismiss.addEventListener("click", () => dialog.close());
			const list = section.querySelector("ul").cloneNode(true);
			list.append(...details.querySelector("ul").cloneNode(true).children);
			dialog.append(heading, dismiss, list);
			dialog.addEventListener("click", e => {
				if (e.target.closest("a")) dialog.close();
				if (e.target !== dialog) return;
				const box = dialog.getBoundingClientRect();
				if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) dialog.close();
			});
			dialog.addEventListener("close", () => dialog.remove());
			document.body.append(dialog);
			dialog.showModal();
		});
	}

	for (const field of document.querySelectorAll("[data-mentions], [data-people]")) {
		// An invitation is one name, with or without its @.
		const people = "people" in field.dataset;
		const label = field.labels[0];
		const frame = people ? field.parentElement : field;
		const network = people && (frame.querySelector("select[name=network]") ?? field.form.elements.network);
		if (network && field.dataset.handle) {
			const showHint = () => {
				const email = network.value === "email";
				field.placeholder = email ? field.dataset.email : field.dataset.handle;
				field.inputMode = email ? "email" : "text";
			};
			network.addEventListener("change", showHint);
			showHint();
		}
		frame.parentElement.classList.add("mention-field");
		const button = create("button", "@");
		button.type = "button";
		button.title = labels.hint;
		button.setAttribute("aria-label", labels.pick);
		button.setAttribute("aria-controls", field.id);
		button.className = "mention-trigger";
		if (!people) label.after(button);

		const menu = create("div");
		menu.className = "mention-menu";
		const list = create("div");
		list.id = field.id + "-mentions";
		list.setAttribute("role", "listbox");
		list.setAttribute("aria-label", labels.pick);
		const status = create("div");
		status.setAttribute("role", "status");
		menu.append(list, status);
		field.setAttribute("aria-autocomplete", "list");
		field.setAttribute("aria-controls", list.id);
		field.setAttribute("aria-haspopup", "listbox");
		// Keep the character count immediately after the field.
		const count = field.nextElementSibling;
		(count?.classList.contains("char-count") ? count : frame).after(menu);
		let timer, controller, index, completed;
		function close() {
			clearTimeout(timer);
			controller?.abort();
			menu.hidden = true;
			field.removeAttribute("aria-activedescendant");
			list.replaceChildren();
			status.textContent = "";
			index = -1;
		}
		close();
		function insert(text, start, end) {
			close();
			field.focus({ preventScroll: true });
			if (field.maxLength >= 0 && field.value.length + text.length - end + start > field.maxLength) {
				status.textContent = labels.long;
				menu.hidden = false;
				return;
			}
			field.setSelectionRange(start, end);
			if (!document.execCommand?.("insertText", false, text)) {
				field.setRangeText(text, start, end, "end");
				field.dispatchEvent(new Event("input", { bubbles: true }));
			}
		}
		button.addEventListener("mousedown", event => event.preventDefault());
		button.addEventListener("click", () => {
			const start = field.selectionStart;
			const before = field.value.slice(0, start);
			insert(/[\p{L}\p{N}_/@.-]$/u.test(before) ? " @" : "@", start, start);
		});
		function activate(i) {
			list.children[index]?.removeAttribute("aria-selected");
			index = i;
			const active = list.children[index];
			active.setAttribute("aria-selected", "true");
			field.setAttribute("aria-activedescendant", active.id);
			active.scrollIntoView({ block: "nearest" });
		}
		function update(event) {
			close();
			if (event.isComposing || document.activeElement !== field || field.selectionStart !== field.selectionEnd) return;
			const end = field.selectionStart;
			const before = field.value.slice(0, end);
			if (people && network.value !== "site") return;
			const match = (people ? /^@?([^@/]{1,99})$/u
				: /(?<![\p{L}\p{N}_/@.-])@([\p{L}\p{N}\p{M}'’+._-][\p{L}\p{N}\p{M}'’+._ -]{0,99})?$/u).exec(before);
			if (!match || before.split("\x60").length % 2 === 0) return;
			// Continuing a sentence after choosing a name must not start another search.
			if (completed && before.startsWith(completed) && match.index < completed.length) return;
			completed = null;
			const query = match[1] || "";
			controller = new AbortController();
			const { signal } = controller;
			timer = setTimeout(async () => {
				try {
					const response = await fetch(endpoint + encodeURIComponent(query) + (people ? "&only=people" : ""), { signal });
					if (!response.ok) throw new Error();
					const pages = await response.json();
					if (signal.aborted) return;
					pages.forEach((page, i) => {
						const option = create("div");
						option.id = list.id + "-" + i;
						option.setAttribute("role", "option");
						const title = create("span", page.title);
						if (pages.some(other => other !== page && other.title === page.title)) {
							title.append(create("small", page.handle));
						}
						const tag = create("span", page.tag);
						tag.className = "tag tone-" + page.type;
						option.append(title, tag);
						option.addEventListener("mousedown", e => e.preventDefault());
						option.addEventListener("click", () => {
							const room = field.maxLength - (field.value.length - end + match.index);
							const space = !people && !field.value[end] && room > page.handle.length ? " " : "";
							const prefix = before.slice(0, match.index) + page.handle;
							insert(page.handle + space, match.index, end);
							if (!status.textContent) {
								completed = prefix + space;
								close();
							}
						});
						list.append(option);
					});
					if (!pages.length) status.textContent = labels.none;
					menu.hidden = people && !pages.length;
					if (pages.length) activate(0);
				} catch {
					if (signal.aborted) return;
					status.textContent = labels.retry;
					menu.hidden = false;
				}
			}, query ? 120 : 0);
		}
		field.addEventListener("input", update);
		// Keep the button under the pointer until its click has fired.
		field.addEventListener("blur", event => {
			if (!menu.hidden && event.relatedTarget?.closest("button, a, summary")) {
				window.addEventListener("click", close, { once: true });
				timer = setTimeout(close, 500);
			} else close();
		});
		field.addEventListener("compositionend", update);
		field.addEventListener("click", close);
		field.addEventListener("keydown", event => {
			if (event.isComposing) return;
			if (["Escape", "ArrowLeft", "ArrowRight", "Home", "End", "Tab"].includes(event.key)) return close();
			const size = list.childElementCount;
			if (!size || event.ctrlKey || event.metaKey || event.shiftKey) return;
			if (event.key === "Enter") {
				event.preventDefault();
				list.children[index].click();
			} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				activate((index + (event.key === "ArrowDown" ? 1 : -1) + size) % size);
			}
		});
	}
})();
