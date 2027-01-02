for (const button of document.querySelectorAll("[data-copy]")) {
	if (!navigator.clipboard) continue;
	button.hidden = false;
	button.addEventListener("click", async () => {
		const text = button.closest(".copy-panel").querySelector(".to-copy");
		const status = button.nextElementSibling;
		try {
			await navigator.clipboard.writeText(text.textContent);
			status.textContent = button.dataset.copied;
			document.dispatchEvent(new Event(button.dataset.copy));
		} catch {
			text.focus();
			window.getSelection().selectAllChildren(text);
			status.textContent = button.dataset.manual;
		}
	});
}

for (const picker of document.querySelectorAll(".reactions")) {
	const row = picker.closest(".actions-row");
	let closing;
	row.addEventListener("pointerenter", () => clearTimeout(closing));
	picker.addEventListener("pointerenter", event => {
		if (event.pointerType === "mouse") picker.open = true;
	});
	row.addEventListener("pointerleave", event => {
		if (event.pointerType !== "mouse" || !picker.open) return;
		closing = setTimeout(() => {
			if (!row.matches(":hover") && !picker.querySelector(":focus-visible")) picker.open = false;
		}, 120);
	});
	picker.addEventListener("focusout", event => {
		if (event.relatedTarget && !picker.contains(event.relatedTarget) && !row.matches(":hover")) picker.open = false;
	});
}
document.addEventListener("click", event => {
	for (const picker of document.querySelectorAll(".reactions[open], .sharing[open]")) {
		if (!picker.contains(event.target)) picker.open = false;
	}
});
document.addEventListener("keydown", event => {
	if (event.key !== "Escape") return;
	for (const picker of document.querySelectorAll(".reactions[open], .sharing[open]")) {
		if (picker.contains(document.activeElement)) picker.querySelector("summary").focus();
		picker.open = false;
	}
});

for (const link of document.querySelectorAll("a.item-image, .image-preview")) {
	link.addEventListener("click", event => {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !window.HTMLDialogElement) return;
		event.preventDefault();
		const dialog = document.createElement("dialog");
		dialog.className = "zoom";
		const source = link.firstElementChild;
		const image = source.cloneNode();
		if (image.tagName === "CANVAS") image.getContext("2d").drawImage(source, 0, 0);
		dialog.setAttribute("aria-label", image.alt || link.getAttribute("aria-label"));
		const close = document.createElement("button");
		close.type = "button";
		close.setAttribute("aria-label", link.dataset.close);
		close.textContent = "×";
		dialog.append(image, close);
		dialog.addEventListener("click", () => dialog.close());
		dialog.addEventListener("close", () => {
			dialog.remove();
			link.focus({ preventScroll: true });
		});
		document.body.append(dialog);
		dialog.showModal();
	});
}

for (const count of document.querySelectorAll(".char-count")) {
	const field = count.previousElementSibling;
	const update = () => { count.textContent = field.value.length + "/" + field.maxLength; };
	field.addEventListener("input", update);
	window.addEventListener("pageshow", update);
	update();
	count.hidden = false;
}

document.addEventListener("click", event => {
	const a = event.target.closest(".feedback a[data-choice]");
	if (!a) return;
	try {
		localStorage.setItem("wbo-choice", JSON.stringify({ id: a.closest(".feedback").id, key: a.dataset.choice, expires: Date.now() + 1800000 }));
	} catch {}
});

try {
	const { finished, keepImage } = document.body.dataset;
	if (finished === "*" || JSON.parse(localStorage.getItem("wbo-choice"))?.expires <= Date.now()) localStorage.removeItem("wbo-choice");
	const images = new Set([keepImage, document.querySelector("input[name=imageKey]")?.value]);
	for (const name of Object.keys(localStorage)) {
		if (!name.startsWith("wbo-write:")) continue;
		const saved = JSON.parse(localStorage.getItem(name));
		if (finished === "*" || name === "wbo-write:" + finished || saved.expires <= Date.now()) localStorage.removeItem(name);
		else images.add(saved.values.imageKey);
	}
	for (const name of Object.keys(localStorage)) {
		if (!name.startsWith("wbo-draft-image:")) continue;
		const expires = Number(localStorage.getItem(name));
		const remove = () => {
			if (Number(localStorage.getItem(name)) !== expires) return;
			indexedDB.deleteDatabase(name);
			localStorage.removeItem(name);
		};
		if (expires <= Date.now() || !images.has(name.split(":")[1])) remove();
		else setTimeout(remove, expires - Date.now());
	}
	const files = localStorage.getItem("wbo-files");
	if (files) {
		const remove = () => {
			if (localStorage.getItem("wbo-files") !== files) return;
			indexedDB.deleteDatabase("wbo-prompt-files");
			localStorage.removeItem("wbo-files");
		};
		if (finished === "*" || files <= Date.now()) remove();
		else setTimeout(remove, files - Date.now());
	}
} catch {
	// Storage may be disabled in this browser.
}

const languages = document.querySelector(".language-choice");
if (languages) {
	document.addEventListener("click", event => {
		if (!languages.contains(event.target)) languages.open = false;
	});
	languages.addEventListener("keydown", event => {
		if (event.key !== "Escape") return;
		languages.open = false;
		languages.querySelector("summary").focus();
	});
}
