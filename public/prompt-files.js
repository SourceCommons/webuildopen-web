// Files wait in this browser while their author writes and signs in. Once the prompt exists, its page
// sends them one by one. Limits are checked here first, then again by the database.
/** One record holds every waiting file. */
const waitingFiles = (mode, work) => new Promise((resolve, reject) => {
	const opening = indexedDB.open("wbo-prompt-files", 1);
	opening.addEventListener("upgradeneeded", () => opening.result.createObjectStore("waiting"));
	opening.addEventListener("error", () => reject(opening.error));
	opening.addEventListener("success", () => {
		const transaction = opening.result.transaction("waiting", mode);
		const request = work(transaction.objectStore("waiting"));
		const end = () => opening.result.close();
		transaction.addEventListener("complete", () => { end(); resolve(request.result); });
		transaction.addEventListener("abort", () => { end(); reject(transaction.error); });
	});
});
const fileWeight = bytes => new Intl.NumberFormat(document.documentElement.lang, { style: "unit", unit: bytes < 1e6 ? "kilobyte" : "megabyte", maximumFractionDigits: 1 })
	.format(bytes < 1e6 ? Math.max(1, Math.round(bytes / 1024)) : bytes / 1024 / 1024);

(() => {
	const box = document.querySelector("[data-files]");
	if (!box || !window.indexedDB) return;
	const rules = JSON.parse(box.dataset.files);
	const form = box.closest("form");
	const input = box.querySelector("input[type=file]");
	const list = box.querySelector("ul");
	const status = box.querySelector("[role=status]");
	const sends = box === form;
	const lifetime = 30 * 60 * 1000;
	const writer = document.body.dataset.writer ?? "";
	let files = [];
	let sending = false;

	const keep = () => {
		const expires = Date.now() + lifetime;
		// The script of every page erases them after this time, or when the person signs out.
		try {
			if (files.length) localStorage.setItem("wbo-files", expires);
			else localStorage.removeItem("wbo-files");
		} catch {}
		return waitingFiles("readwrite", table => files.length ? table.put({ files, writer, expires }, "files") : table.delete("files"));
	};
	async function waiting() {
		const record = await waitingFiles("readonly", table => table.get("files"));
		if (!record) return [];
		if (record.expires > Date.now() && (!record.writer || record.writer === writer)) return record.files;
		await waitingFiles("readwrite", table => table.delete("files"));
		return [];
	}

	const audience = () => box.dataset.audience ?? form.elements.audience.value;
	/** What is wrong with these files, and whether the Pro limits would take them. */
	function problem(some) {
		const limit = rules.limits[audience()];
		for (const file of some) {
			if (!rules.types.includes(/\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase())) return { text: file.name + ", " + rules.type };
			if (!file.size) return { text: file.name + ", " + rules.empty };
			if (file.size > rules.limits.experts.each) return { text: file.name + ", " + rules.one };
		}
		const pro = audience() === "everyone";
		if (rules.used.files + some.length > limit.files) return { text: rules.many[audience()], pro };
		if (rules.used.bytes + some.reduce((sum, { size }) => sum + size, 0) > limit.prompt) return { text: rules.heavy[audience()], pro };
		return null;
	}
	function say(found) {
		status.replaceChildren();
		status.classList.toggle("error", !!found);
		if (!found) return;
		const text = document.createElement("span");
		text.textContent = rules.prefix + " " + found.text + " ";
		status.append(text);
		if (!found.pro) return;
		const way = document.createElement(box.dataset.toPro ? "a" : "button");
		way.textContent = rules.pro;
		if (box.dataset.toPro) way.href = box.dataset.toPro;
		else {
			way.type = "button";
			way.className = "as-link";
			way.addEventListener("click", () => {
				const radio = [...form.elements.audience].find(({ value }) => value === "experts");
				radio.checked = true;
				radio.dispatchEvent(new Event("change", { bubbles: true }));
				radio.focus();
			});
		}
		status.append(way);
	}
	function show() {
		list.replaceChildren(...files.map(file => {
			const line = document.createElement("li");
			const weight = document.createElement("span");
			weight.className = "meta";
			weight.textContent = fileWeight(file.size);
			const remove = document.createElement("button");
			remove.type = "button";
			remove.className = "as-link";
			remove.textContent = "×";
			remove.setAttribute("aria-label", rules.remove.replace("{name}", file.name));
			remove.addEventListener("click", async () => {
				files = files.filter(one => one !== file);
				show();
				say(problem(files));
				await keep().catch(() => null);
				if (sends) return send();
				input.focus();
			});
			remove.hidden = sending && file === files[0];
			line.append(file.name, " ", weight, " ", remove);
			return line;
		}));
	}

	async function send() {
		if (sending) return show();
		sending = true;
		await sendAll().finally(() => { sending = false; });
		show();
	}
	/** One by one. Files chosen in the meantime join the end of the line. */
	async function sendAll() {
		while (files.length) {
			const found = problem(files);
			show();
			if (found) return say(found);
			const [file] = files;
			status.classList.remove("error");
			status.textContent = rules.sending.replace("{name}", file.name);
			const answer = await fetch(form.action, {
				method: "POST", body: file,
				headers: { "Content-Type": "application/octet-stream", "X-Form-Token": form.elements.csrf.value, "X-File-Name": encodeURIComponent(file.name) },
			}).catch(() => null);
			if (!answer?.ok) {
				const why = await answer?.json().catch(() => null);
				show();
				return say({ text: why?.message ?? rules.lost, pro: why?.full && !!box.dataset.toPro });
			}
			files = files.filter(one => one !== file);
			rules.used.files++;
			rules.used.bytes += file.size;
			await keep().catch(() => null);
		}
		if (location.search) location.replace(location.pathname + "#files");
		else location.reload();
	}

	if (sends) {
		input.addEventListener("change", () => {
			const names = new Set([...input.files].map(({ name }) => name));
			files = [...files.filter((file, place) => (sending && !place) || !names.has(file.name)), ...input.files];
			input.value = "";
			send();
		});
		if (new URLSearchParams(location.search).has("files")) {
			waiting().then(found => {
				files = found;
				if (files.length) return send();
				history.replaceState(null, "", location.pathname);
			}).catch(() => null);
		}
		return;
	}

	input.parentElement.hidden = false;
	if (form.elements.kept) form.elements.kept.value = "yes";
	waiting().then(found => {
		files = found;
		show();
		if (files.length) say(problem(files));
	}).catch(() => null);
	input.addEventListener("change", async () => {
		const names = new Set([...input.files].map(({ name }) => name));
		const next = [...files.filter(({ name }) => !names.has(name)), ...input.files];
		input.value = "";
		const found = problem(next);
		// A file that cannot be sent is left out. One too many stays in view, so that people choose.
		if (!found || found.pro !== undefined) files = next;
		show();
		say(found);
		if (found) return;
		await keep().then(() => { status.textContent = rules.kept; }, () => say({ text: rules.lost }));
	});
	form.addEventListener("change", event => {
		if (event.target.name !== "audience") return;
		const found = problem(files);
		say(found);
		if (!found) keep().catch(() => null);
	});
	// Like the text, they wait for 30 minutes after the last change.
	let renewed = Date.now();
	form.addEventListener("input", () => {
		if (!files.length || Date.now() - renewed < 60000) return;
		renewed = Date.now();
		keep().catch(() => null);
	});
	form.addEventListener("submit", event => {
		if (event.submitter?.value === "discard") {
			files = [];
			keep().catch(() => null);
			return;
		}
		const found = problem(files);
		if (!found) return;
		event.preventDefault();
		say(found);
		status.scrollIntoView({ block: "center" });
	});
	form.querySelector("[data-erase]")?.addEventListener("click", () => {
		files = [];
		keep().catch(() => null);
	});
})();
