(() => {
	const file = document.getElementById("image");
	const field = file.closest(".image-field");
	const paste = field.querySelector("[data-paste]");
	const status = field.querySelector("[role=status]");
	const preview = field.querySelector("canvas");
	paste.hidden = false;
	function attach(image) {
		if (!image || !file.accept.split(",").includes(image.type) || image.size > Number(paste.dataset.max)) {
			status.textContent = image?.size > Number(paste.dataset.max) ? paste.dataset.heavy : paste.dataset.invalid;
			return;
		}
		const transfer = new DataTransfer();
		transfer.items.add(image);
		file.files = transfer.files;
		file.dispatchEvent(new Event("change", { bubbles: true }));
	}
	field.addEventListener("paste", event => {
		event.preventDefault();
		attach(event.clipboardData.files[0]);
	});
	paste.addEventListener("click", async () => {
		try {
			const items = await navigator.clipboard.read();
			for (const item of items) {
				const type = item.types.find(one => file.accept.split(",").includes(one));
				if (type) {
					const blob = await item.getType(type);
					attach(new File([blob], "image." + type.split("/")[1], { type }));
					return;
				}
			}
			status.textContent = paste.dataset.invalid;
		} catch {
			status.textContent = paste.dataset.paste;
		}
	});
	file.addEventListener("change", async () => {
		preview.hidden = true;
		status.textContent = "";
		const image = file.files[0];
		if (!image) return;
		if (image.size > Number(paste.dataset.max) || !file.accept.split(",").includes(image.type)) {
			file.value = "";
			status.textContent = image.size > Number(paste.dataset.max) ? paste.dataset.heavy : paste.dataset.invalid;
			return;
		}
		const remove = field.querySelector("[name=removeImage]");
		if (remove) remove.checked = false;
		try {
			const bitmap = await createImageBitmap(image);
			if (file.files[0] === image) {
				const scale = Math.min(1, 1920 / bitmap.width, 1440 / bitmap.height);
				preview.width = Math.max(1, Math.round(bitmap.width * scale));
				preview.height = Math.max(1, Math.round(bitmap.height * scale));
				preview.getContext("2d").drawImage(bitmap, 0, 0, preview.width, preview.height);
				preview.hidden = false;
			}
			bitmap.close();
		} catch {
			// The server still checks the actual contents of every file.
		}
	});
})();

// A File cannot travel in the signed draft cookie. It stays in this browser,
// including when an email sign-in link opens another tab.
(() => {
	const key = document.querySelector("input[name=imageKey]");
	if (!key) return;
	const form = key.form;
	const field = key.closest(".image-field");
	const file = field.querySelector("#image");
	const clear = field.querySelector("[data-clear-image]");
	const status = field.querySelector("[role=status]");
	field.hidden = false;
	const database = () => "wbo-draft-image:" + key.value;
	const lifetime = 30 * 60 * 1000;
	async function access(write) {
		const name = database();
		const db = await new Promise((resolve, reject) => {
			const request = indexedDB.open(name, 1);
			request.addEventListener("upgradeneeded", () => request.result.createObjectStore("images"));
			request.addEventListener("success", () => resolve(request.result));
			request.addEventListener("error", () => reject(request.error));
		});
		try {
			return await new Promise((resolve, reject) => {
				const tx = db.transaction("images", write ? "readwrite" : "readonly");
				const store = tx.objectStore("images");
				const request = write ? store.put(write, "file") : store.get("file");
				tx.addEventListener("complete", () => resolve(request.result));
				tx.addEventListener("abort", () => reject(tx.error));
			});
		} finally {
			db.close();
		}
	}
	let busy = false;
	let restoring = false;
	let savedFile;
	let pending;
	function lock(value) {
		busy = value;
		for (const button of form.querySelectorAll("button[name=intent]")) button.disabled = value;
	}
	// Start writing on selection, not on the first attempt to publish.
	function save(image) {
		if (!key.value) key.value = crypto.randomUUID();
		const expires = Date.now() + lifetime;
		try {
			localStorage.setItem(database(), String(expires));
			pending = access({ file: image }).then(() => {
				if (file.files[0] === image) savedFile = image;
			}).catch(unavailable);
		} catch { unavailable(); }
	}
	function unavailable() {
		if (field.dataset.guest) status.textContent = key.dataset.unavailable;
	}
	file.addEventListener("change", () => {
		const image = file.files[0];
		clear.hidden = !image;
		if (!image) key.value = "";
		else if (!restoring) save(image);
	});
	clear.addEventListener("click", () => {
		if (key.value) {
			try {
				indexedDB.deleteDatabase(database());
				localStorage.removeItem(database());
			} catch {
				// Storage may be disabled. Still clear the file from the form.
			}
		}
		file.value = "";
		file.dispatchEvent(new Event("change", { bubbles: true }));
	});
	function restore() {
		if (!key.value) return;
		lock(true);
		const name = database();
		access().then(saved => {
			if (file.files.length || name !== database()) return;
			if (!saved || Number(localStorage.getItem(name)) <= Date.now()) throw new Error();
			const transfer = new DataTransfer();
			transfer.items.add(saved.file);
			file.files = transfer.files;
			savedFile = file.files[0];
			restoring = true;
			file.dispatchEvent(new Event("change"));
			restoring = false;
		}).catch(() => {
			key.value = "";
			status.textContent = key.dataset.missing;
		}).finally(() => lock(false));
	}
	form.addEventListener("restore-image", restore);
	if (key.value) document.addEventListener("DOMContentLoaded", () => {
		if (!busy && !file.files.length) restore();
	});
	form.addEventListener("submit", async event => {
		if (busy) return event.preventDefault();
		const image = file.files[0];
		if (!image || !key.value) return;
		try { localStorage.setItem(database(), String(Date.now() + lifetime)); } catch { /* normal upload */ }
		if (image === savedFile) return;
		event.preventDefault();
		lock(true);
		await pending;
		lock(false);
		if (image !== savedFile) {
			if (field.dataset.guest) return unavailable();
			// A signed-in user can still upload directly if storage is unavailable.
			key.value = "";
		}
		form.requestSubmit(event.submitter);
	});
})();
