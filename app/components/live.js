// Notifications carry no message data. Always re-read with the current session.
const mail = document.querySelector("[data-mail]");
if (mail && document.body.hasAttribute("data-live")) {
	const owner = mail.dataset.mail;
	const news = document.querySelector("[data-news]");
	const conversation = document.querySelector(".private-thread");
	const thread = conversation?.hasAttribute("data-latest") ? conversation : null;
	const inbox = document.querySelector("[data-inbox]");
	let socket, retry, fallback, busy = false, pending = false, stopped = false, delay = 1000;

	function reconcile(list) {
		const wasAtEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 100;
		const nodes = [...list.children].map((fresh) => {
			const current = document.getElementById(fresh.id);
			// Preserve focus, expanded originals and an edit in progress.
			return current && (current.isEqualNode(fresh) || current.querySelector("details[open]")) ? current : fresh;
		});
		const editing = [];
		for (const old of thread.querySelectorAll(":scope > li")) {
			if (nodes.includes(old)) continue;
			if (old.querySelector("details[open] textarea")) editing.push(old);
			else old.remove();
		}
		nodes.unshift(...editing);
		for (const [index, node] of nodes.entries()) {
			if (thread.children[index] !== node) thread.insertBefore(node, thread.children[index] ?? null);
		}
		if (wasAtEnd) window.scrollTo(0, document.documentElement.scrollHeight);
	}

	function badge(link, count) {
		const label = link.dataset.news || link.dataset.label;
		link.querySelector("span").textContent = label + (count ? " (" + count + ")" : "");
		link.querySelector("b").textContent = count || "";
	}

	function invalidate() {
		closeMail();
		if (conversation || inbox) location.reload();
		else badge(mail, 0);
		if (news) badge(news, 0);
	}

	function scheduleFallback() {
		clearTimeout(fallback);
		// Some signals (including private invitations) have no public audience.
		if (!stopped && !document.hidden) fallback = setTimeout(refresh, socket?.readyState === WebSocket.OPEN ? 60000 : 5000);
	}

	async function refresh() {
		if (stopped) return;
		if (busy) { pending = true; return; }
		busy = true;
		clearTimeout(fallback);
		try {
			const show = (thread || inbox) && !document.hidden;
			const response = await fetch(show ? location.href : "/actions/unread", {
				cache: "no-store", redirect: "manual", headers: { "X-Mail-Viewer": owner },
			});
			if (response.status === 403 || response.type === "opaqueredirect") {
				invalidate();
				return;
			}
			if (!response.ok) throw new Error();
			if (show) {
				const doc = new DOMParser().parseFromString(await response.text(), "text/html");
				const link = doc.querySelector("[data-mail]");
				if (stopped) return;
				if (link?.dataset.mail !== owner) return invalidate();
				badge(mail, link.querySelector("b").textContent);
				const freshNews = doc.querySelector("[data-news]");
				if (news && freshNews) badge(news, freshNews.querySelector("b").textContent);
				if (inbox) {
					const fresh = doc.querySelector("[data-inbox]");
					if (fresh && !fresh.isEqualNode(inbox)) inbox.replaceChildren(...fresh.children);
				} else {
					const list = doc.querySelector(".private-thread[data-latest]");
					const older = document.querySelector("[data-older]");
					const fresh = doc.querySelector("[data-older]");
					if (older && fresh && !older.isEqualNode(fresh)) older.replaceWith(fresh);
					if (list && !thread.isEqualNode(list)) reconcile(list);
				}
			} else {
				const state = await response.json();
				if (stopped) return;
				if (state.owner !== owner) return invalidate();
				if (news) badge(news, state.news);
				badge(mail, state.count);
			}
		} catch {
			scheduleFallback();
		} finally {
			busy = false;
			scheduleFallback();
			if (pending) { pending = false; refresh(); }
		}
	}

	function connect() {
		if (stopped) return;
		const url = new URL("/actions/live", location.href);
		url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
		const connection = new WebSocket(url);
		socket = connection;
		socket.addEventListener("open", () => { delay = 1000; refresh(); });
		socket.addEventListener("message", refresh);
		socket.addEventListener("close", () => {
			if (stopped || connection !== socket) return;
			scheduleFallback();
			retry = setTimeout(connect, delay);
			delay = Math.min(30000, delay * 2);
		});
	}
	function closeMail() {
		stopped = true;
		clearTimeout(retry);
		clearTimeout(fallback);
		socket?.close();
	}
	window.addEventListener("pagehide", closeMail);
	window.addEventListener("pageshow", (event) => {
		if (event.persisted) { stopped = false; scheduleFallback(); connect(); }
	});
	document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
	// Recover missed signals if a proxy or mobile network interrupted the connection.
	scheduleFallback();
	connect();
}

// Same names as in feedback.tsx: a reaction is filled once it is one's own.
const drawing = (name, mine) => "/reactions/" + name + (mine ? "-on" : "") + ".svg";

// Only move the voted root. Its replies, open forms and drafts travel with it.
function rankThread(form, total) {
	const row = form.closest("li");
	if (!row?.parentElement.matches(".threads")) return;
	const list = row.parentElement;
	row.dataset.votes = total;
	const next = [...list.children].find(other => other !== row && (
		Number(other.dataset.votes) < total ||
		(Number(other.dataset.votes) === total && Number(other.dataset.order) > Number(row.dataset.order))
	)) ?? null;
	if (row.nextElementSibling === next) return;
	const focused = row.contains(document.activeElement) && document.activeElement;
	const top = form.getBoundingClientRect().top;
	if (list.moveBefore) list.moveBefore(row, next);
	else list.insertBefore(row, next);
	if (focused) focused.focus({ preventScroll: true });
	window.scrollBy(0, form.getBoundingClientRect().top - top);
}

// A guest chose an icon. Return focus to that choice without sending a vote
// as an account they had not yet selected.
for (const form of document.querySelectorAll("form.feedback")) {
	if (location.hash === "#" + form.id) {
		try {
			const choice = JSON.parse(localStorage.getItem("wbo-choice"));
			if (choice?.id === form.id && choice.expires > Date.now()) {
				localStorage.removeItem("wbo-choice");
				const button = [...form.querySelectorAll("[data-choice]")].find(el => el.dataset.choice === choice.key);
				if (button) window.addEventListener("pageshow", () => requestAnimationFrame(() => {
					const picker = button.closest("details");
					if (picker) picker.open = true;
					if (button.getAttribute("aria-pressed") === "true") return;
					button.focus();
					button.dataset.pending = "";
					const clear = () => delete button.dataset.pending;
					button.addEventListener("blur", clear, { once: true });
					form.addEventListener("submit", clear, { once: true });
				}), { once: true });
			}
		} catch { /* Storage may be disabled. */ }
	}
	form.addEventListener("submit", async (event) => {
		const button = event.submitter;
		if (!button) return;
		event.preventDefault();
		if (form.hasAttribute("aria-busy")) return;
		form.setAttribute("aria-busy", "true");
		const status = form.querySelector("[role=status]");
		status.textContent = "";
		try {
			const response = await fetch(form.action, {
				method: "POST", headers: { Accept: "application/json" }, body: new FormData(form, button),
			});
			if (!response.ok) throw new Error();
			const stats = await response.json();
			document.dispatchEvent(new CustomEvent("reaction-changed", { detail: stats.mine ? "reaction_saved" : "reaction_removed" }));
			const counter = form.querySelector(".total-reactions b");
			const total = stats.like + stats.thanks + stats.love + stats.wow;
			for (const control of form.querySelectorAll("[data-choice]")) {
				const key = control.dataset.choice;
				const selected = counter ? stats.mine === key : !!stats.mine;
				control.setAttribute("aria-pressed", String(selected));
				control.value = selected ? "remove" : key;
				control.querySelector("b").textContent = (counter ? stats[key] : total) || "";
				const icon = control.querySelector("img");
				if (icon) icon.src = drawing(counter ? key : "up", selected);
			}
			if (form.elements.namedItem("message")) rankThread(form, total);
			if (counter) {
				counter.textContent = total || "";
				counter.previousElementSibling.src = drawing(stats.mine ?? "like", !!stats.mine);
			}
		} catch {
			status.textContent = form.dataset.error;
			document.dispatchEvent(new CustomEvent("reaction-changed", { detail: "reaction_failed" }));
		} finally { form.removeAttribute("aria-busy"); }
	});
}

// Hold a draft while its form is navigating, including from a second tab.
for (const draft of document.querySelectorAll("input[name=draft]")) {
	const form = draft.form;
	let pending = false;
	let ready = false;
	window.addEventListener("pageshow", () => { pending = false; });
	form.addEventListener("submit", event => {
		if (ready) return;
		if (pending) return event.preventDefault();
		pending = true;
		if (!navigator.locks) return;
		event.preventDefault();
		navigator.locks.request("draft:" + draft.value, async () => {
			ready = true;
			form.requestSubmit(event.submitter);
			ready = false;
			await new Promise(resolve => {
				window.addEventListener("pagehide", resolve, { once: true });
				setTimeout(resolve, 15000);
			});
			pending = false;
		});
	});
}
