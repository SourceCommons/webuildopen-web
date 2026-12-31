// Enhance ordinary fields so the same Markdown also works without this script.
(() => {
	const labels = JSON.parse(document.currentScript.dataset.labels);
	const tools = [
		["bold", labels.initial, "**", "b"],
		["italic", "I", "*", "i"],
		["strike", "S", "~~"],
		["underline", "U", "++", "u"],
		["link", "", "", "k"],
		["code", "<>", "`"],
		["quote", "“", "> "],
	];

	function format(field, action, marker) {
		const value = field.value;
		let start = field.selectionStart, end = field.selectionEnd;
		let selected = value.slice(start, end);
		let replacement, offset = 0, length = selected.length;
		if (action === "quote") {
			start = value.lastIndexOf("\n", start - 1) + 1;
			const lines = value.slice(start, end).split("\n");
			const remove = lines.every(line => line.startsWith("> "));
			replacement = lines.map(line => remove ? line.slice(2) : "> " + line).join("\n");
			offset = selected ? 0 : replacement.length;
			length = replacement.length - offset;
		} else if (action === "link") {
			const address = /^https:\/\/\S+$/.test(selected);
			const label = address ? labels.text : selected || labels.text;
			replacement = "[" + label + "](" + (address ? selected : "https://") + ")";
			offset = selected && !address ? label.length + 3 : 1;
			length = selected && !address ? 8 : label.length;
		} else {
			if (selected.trim()) {
				start += selected.length - selected.trimStart().length;
				end -= selected.length - selected.trimEnd().length;
				selected = value.slice(start, end);
			}
			let before = marker, after = marker;
			if (action === "code") {
				const longest = Math.max(0, ...Array.from(selected.matchAll(/`+/g), match => match[0].length));
				if (selected.includes("\n")) {
					const fence = "`".repeat(Math.max(3, longest + 1));
					before = (start && value[start - 1] !== "\n" ? "\n" : "") + fence + "\n";
					after = "\n" + fence + (end < value.length && value[end] !== "\n" ? "\n" : "");
				} else {
					before = after = "`".repeat(longest + 1);
					if (selected.startsWith("`") || selected.endsWith("`")) {
						before += " ";
						after = " " + after;
					}
				}
			}
			const wrapped = value.slice(0, start).endsWith(before) && value.slice(end).startsWith(after);
			// Adding italics to bold text must keep both existing asterisks.
			const boldOnly = action === "italic" && /(^|[^*])\*\*$/.test(value.slice(0, start));
			if (wrapped && !boldOnly) {
				start -= before.length;
				end += after.length;
				replacement = selected;
			} else {
				replacement = before + selected + after;
				offset = before.length;
			}
			length = selected.length;
		}
		field.focus();
		if (field.maxLength >= 0 && value.length - end + start + replacement.length > field.maxLength) {
			field.setCustomValidity(labels.limit);
			field.reportValidity();
			field.setCustomValidity("");
			return;
		}
		field.setSelectionRange(start, end);
		// Keep the browser's undo history wherever it supports insertText.
		if (!document.execCommand?.("insertText", false, replacement)) {
			field.setRangeText(replacement, start, end);
			field.dispatchEvent(new Event("input", { bubbles: true }));
		}
		field.setSelectionRange(start + offset, start + offset + length);
	}

	function enhance(field) {
		const bar = document.createElement("div");
		bar.className = "format";
		bar.setAttribute("role", "toolbar");
		bar.setAttribute("aria-label", labels.group);
		// One tab stop per toolbar. Arrow keys move between its controls.
		bar.addEventListener("keydown", event => {
			const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
			if (!step) return;
			event.preventDefault();
			const buttons = [...bar.children];
			const index = buttons.indexOf(event.target);
			const next = buttons[(index + step + buttons.length) % buttons.length];
			event.target.tabIndex = -1;
			next.tabIndex = 0;
			next.focus();
		});
		for (const [name, symbol, marker, shortcut] of tools) {
			const button = document.createElement("button");
			button.type = "button";
			button.tabIndex = bar.childElementCount ? -1 : 0;
			button.dataset.format = name;
			button.textContent = symbol;
			button.title = labels[name] + (shortcut ? " (Ctrl/⌘+" + shortcut.toUpperCase() + ")" : "");
			button.setAttribute("aria-label", labels[name]);
			button.setAttribute("aria-controls", field.id);
			button.addEventListener("mousedown", event => event.preventDefault());
			button.addEventListener("click", () => format(field, name, marker));
			bar.append(button);
		}
		field.before(bar);
		field.addEventListener("keydown", event => {
			if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing) return;
			const tool = tools.find(one => one[3] === event.key.toLowerCase());
			if (!tool) return;
			event.preventDefault();
			format(field, tool[0], tool[2]);
		});
	}
	// Leave closed edits unchanged so live messages still match the server copy.
	function enhanceVisible(root) {
		for (const field of root.querySelectorAll("[data-markdown]")) {
			if (!field.closest("details:not([open])") && !field.previousElementSibling?.classList.contains("format")) {
				enhance(field);
			}
		}
	}
	enhanceVisible(document);
	document.addEventListener("toggle", event => {
		if (event.target.open) enhanceVisible(event.target);
	}, true);
})();
