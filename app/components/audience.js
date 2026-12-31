(() => {
	const panel = document.getElementById("audience");
	const settings = document.getElementById("audience-settings");
	const { page, member, kind, resource, results, confirmed } = panel.dataset;
	const key = "wbo_audience";
	const visit = "wbo_visit";
	const read = name => panel.ownerDocument.cookie.split("; ").find(c => c.startsWith(name + "="))?.split("=")[1];
	const write = (name, value, seconds) => {
		panel.ownerDocument.cookie = name + "=" + value + "; Max-Age=" + seconds + "; Path=/; SameSite=Lax; Secure";
	};
	const choice = () => read(key);
	const allowed = () => /^[a-f0-9-]{36}\.\d+$/.test(choice());
	const expiry = () => Number(choice()?.split(".")[1]);
	function accept(until = Date.now() + 15552000000) {
		write(key, crypto.randomUUID() + "." + until, Math.floor((until - Date.now()) / 1000));
		write(visit, "", 0);
	}
	let arrival = allowed();
	let hiddenAt;
	let background = 0;
	let started;
	let visitor;
	let changing = false;

	function show() {
		panel.hidden = !changing && (!page || Boolean(choice()));
		settings.hidden = !panel.hidden;
		for (const button of panel.querySelectorAll("button")) {
			const active = button.value === "yes" ? allowed() : choice() === "no";
			button.setAttribute("aria-pressed", String(active));
		}
	}
	settings.addEventListener("click", () => {
		changing = true;
		show();
		panel.querySelector("button").focus();
	});
	for (const button of panel.querySelectorAll("button")) {
		button.addEventListener("click", () => {
			const restore = changing;
			changing = false;
			if (button.value === "yes") {
				if (!allowed()) accept();
				start(false);
			} else {
				started = undefined;
				write(key, "no", 15552000);
				write(visit, "", 0);
			}
			show();
			if (restore) settings.focus();
		});
	}

	function channel() {
		if (!document.referrer) return "direct";
		const url = new URL(document.referrer);
		if (url.origin === location.origin) return "internal";
		const host = url.hostname;
		if (/(^|\.)(google|bing|duckduckgo|ecosia|yahoo)\./.test(host)) return "search";
		if (/(^|\.)(linkedin|facebook|instagram|twitter|x|reddit|t\.co|bsky)\./.test(host)) return "social";
		if (host === "github.com") return "github";
		return "referral";
	}

	// UUIDv7 starts with the session timestamp. Renew after 30 minutes idle or 24 hours.
	function session(leaving) {
		const now = Date.now();
		let [id, source, first] = (read(visit) || "").split(".");
		if (!id || now - Number(first) >= 86400000) {
			if (leaving) return null;
			const time = now.toString(16).padStart(12, "0");
			id = time.slice(0, 8) + "-" + time.slice(8) + "-7" + crypto.randomUUID().slice(15);
			source = channel();
			first = now;
		}
		const remaining = Math.floor((expiry() - now) / 1000);
		if (!leaving) write(visit, [id, source, first].join("."), Math.min(1800, remaining));
		return { session: id, channel: source };
	}

	function send(events, extra) {
		if (started === undefined || !allowed() || choice() !== visitor) return;
		try {
			const current = session(events[0] === "$pageleave");
			if (!current) return;
			const body = JSON.stringify({
				events, ...current, page, lang: document.documentElement.lang, signed_in: member === "true",
				kind, resource_type: resource, results, ...extra,
				device: innerWidth < 768 ? "Mobile" : innerWidth < 1024 ? "Tablet" : "Desktop",
			});
			fetch("/actions/audience", {
				method: "POST", headers: { "Content-Type": "application/json" }, body,
				keepalive: true, referrerPolicy: "no-referrer",
			}).catch(() => {});
		} catch { /* Storage unavailable: leave the site usable. */ }
	}

	function start(onArrival) {
		if (!page || !allowed() || started !== undefined || document.hidden || document.prerendering) return;
		visitor = choice();
		arrival = false;
		background = 0;
		hiddenAt = undefined;
		started = performance.now();
		const events = ["$pageview"];
		if (results) events.push("search_results_viewed");
		if (page === "add" && document.querySelector("form.editor")) events.push("editor_opened");
		// A confirmation belongs to this navigation only, never a restore or a later opt-in.
		if (onArrival && confirmed) events.push(confirmed);
		if (onArrival && document.querySelector("main .error")) events.push("form_error_shown");
		send(events);
	}
	function leave() {
		if (started === undefined) return;
		const load = performance.getEntriesByType("navigation")[0]?.loadEventEnd;
		send(["$pageleave"], {
			duration: Math.min(86400, ((hiddenAt ?? performance.now()) - started - background) / 1000),
			load_ms: load && load < 600000 ? Math.round(load) : undefined,
		});
		started = undefined;
	}

	show();
	start(arrival);
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) {
			hiddenAt = performance.now();
		} else {
			if (hiddenAt !== undefined) background += performance.now() - hiddenAt;
			hiddenAt = undefined;
			if (visitor && visitor !== choice()) started = undefined;
			show();
			start(arrival);
		}
	});
	window.addEventListener("pagehide", leave);
	window.addEventListener("pageshow", event => {
		if (event.persisted) { show(); start(false); }
	});
	document.addEventListener("submit", event => {
		const form = event.target;
		const button = event.submitter;
		if (form.matches(".welcome form, form.search")) send(["search_submitted"]);
		if (page === "add" && (form.matches(".editor") || button?.value === "publish")) send(["publication_submitted"]);
		if (page === "sign-in" && form.matches(".sign-in")) {
			send(["sign_in_started"], { method: button?.name === "method" ? button.value : "email" });
		}
		if (allowed() && (form.matches('[action="/actions/sign-out"]') || button?.value === "delete" && !page)) {
			accept(expiry());
		}
	});
	document.addEventListener("click", event => {
		const link = event.target.closest("main a");
		if (page === "search" && link?.matches(".entry-name a, .names a")) send(["search_result_clicked"]);
		if (link?.matches("a[rel~=ugc]")) send(["outbound_link_clicked"]);
	});
	document.addEventListener("prompt-copied", () => send(["assistant_prompt_copied"]));
	document.addEventListener("reaction-changed", event => send([event.detail]));
})();
