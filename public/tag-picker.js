// The page supplies word weights, never sending unfinished project descriptions to a service.
const valid = value => /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .+#_’'-]{0,19}$/u.test(value);
const clean = text => text.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
const fold = text => clean(text).normalize("NFD").replace(/\p{M}+/gu, "")
	.replaceAll("œ", "oe").replaceAll("æ", "ae").replaceAll("ß", "ss").replaceAll("ø", "o")
	.replaceAll("ł", "l").replace(/[’‘`´]/g, "'");
const stems = text => new Set((fold(text).match(/[\p{L}\p{N}]+/gu) || [])
	.map(word => word.length <= 3 ? word : word.replace(/(?:aux|eaux)$/, "al").replace(/(?:ees|es|ee|s|x|e)$/, "")));

// A normalized edit distance of at most 10%. A single typo also counts on shorter words.
function close(a, b) {
	const left = [...a], right = [...b];
	const length = Math.max(left.length, right.length);
	const limit = Math.max(1, Math.floor(length / 10));
	if (length < 5 || Math.abs(left.length - right.length) > limit) return false;
	let row = Array.from({ length: right.length + 1 }, (_, i) => i);
	for (const char of left) {
		const next = [row[0] + 1];
		right.forEach((other, j) => next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + Number(char !== other))));
		row = next;
	}
	return row[right.length] <= limit;
}

for (const search of document.querySelectorAll(".keyword input")) {
	const form = search.form;
	const picks = search.closest("fieldset").querySelector(".topic-picks");
	const button = search.nextElementSibling;
	const hint = button.nextElementSibling;
	function read(label) {
		const box = label.querySelector("input");
		const name = label.querySelector("span").firstChild.textContent;
		const names = label.dataset.names.split("|").map(fold);
		const weights = (label.dataset.words || "").split(" ").filter(Boolean).map(pair => pair.split(":"));
		return { label, box, name, names, weights };
	}
	const tags = [...picks.children].map(read);
	function create(name) {
		const label = document.createElement("label");
		label.className = "label label-7";
		label.dataset.names = name;
		const box = document.createElement("input");
		box.type = "checkbox";
		box.name = "tags";
		box.value = "k:" + name;
		const span = document.createElement("span");
		const count = document.createElement("small");
		count.setAttribute("aria-hidden", "true");
		count.textContent = "0";
		span.append(name, count);
		label.append(box, span);
		picks.append(label);
		const tag = read(label);
		tags.push(tag);
		return tag;
	}
	for (const id of JSON.parse(search.dataset.restore || "[]")) {
		if (typeof id !== "string" || !id.startsWith("k:") || !valid(id.slice(2))) continue;
		if (!tags.some(tag => tag.box.value === id)) create(id.slice(2)).box.checked = true;
	}
	const exact = query => tags.find(tag => tag.names.slice(0, 2).includes(query));
	function update() {
		const title = form.elements.title?.value || "";
		const description = form.elements.summary?.value || "";
		const lead = stems(title), body = stems(description);
		const text = " " + fold(title + " " + description).replace(/[^\p{L}\p{N}]+/gu, " ") + " ";
		const query = fold(search.value);
		const existing = query && exact(query);
		let near;
		for (const tag of tags) {
			const similar = query && !existing && tag.names.slice(0, 2).some(name => close(query, name));
			if (similar && !near) near = tag;
			tag.label.hidden = !!query && !similar && !tag.box.checked && !tag.names.some(name => name.includes(query));
			const direct = tag.names.some(name => (name.length > 3 || /\d/.test(name)) && text.includes(" " + name + " "));
			tag.score = tag.weights.reduce((score, [term, weight]) =>
				score + weight * (lead.has(term) ? 2 : body.has(term) ? 1 : 0), direct ? 1000 : 0);
			tag.match = tag === existing ? 3 : similar ? 2 : query && tag.names.some(name => name.startsWith(query)) ? 1 : 0;
		}
		// Preserve the server's popularity and language order when the relevance is equal.
		const sorted = tags.toSorted((a,b) => b.match - a.match || b.score - a.score);
		sorted.forEach(({ label }, i) => {
			if (picks.children[i] !== label) picks.insertBefore(label, picks.children[i]);
		});
		hint.textContent = near ? search.dataset.near + " · " + near.name : "";
		button.hidden = !valid(clean(search.value)) && !existing;
		button.textContent = (existing ? search.dataset.select : search.dataset.add)
			.replace("{name}", () => existing ? existing.name : clean(search.value));
	}
	function accept() {
		const name = clean(search.value);
		const tag = exact(fold(name)) || (valid(name) && create(name));
		if (!tag) return;
		search.value = "";
		tag.box.checked = true;
		tag.box.dispatchEvent(new Event("input", { bubbles: true }));
		search.focus();
		update();
	}
	button.addEventListener("click", accept);
	search.addEventListener("keydown", event => {
		if (event.key === "Enter" && !event.isComposing) {
			event.preventDefault();
			accept();
		}
	});
	picks.addEventListener("input", () => { search.value = ""; update(); });
	for (const field of [search, form.elements.title, form.elements.summary]) field?.addEventListener("input", update);
	form.addEventListener("change", update);
	form.addEventListener("submit", () => { if (search.value.trim()) accept(); });
	update();
}
