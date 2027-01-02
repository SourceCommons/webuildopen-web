(() => {
	// The server repeats these checks. Disabled branches never submit stale answers.
	const other = "~other:";
	function matches(rule, seen) {
		const answer = seen.get(rule.source);
		if (!answer) return false;
		switch (rule.op) {
			case "answered": return answer.length > 0;
			case "empty": return answer.length === 0;
			case "is": return answer.includes(rule.value);
			case "not": return answer.length > 0 && !answer.includes(rule.value);
			case "contains": return answer.some(v => v.toLowerCase().includes(rule.value.toLowerCase()));
			case "above": return answer.some(v => Number(v) > Number(rule.value));
			case "below": return answer.some(v => Number(v) < Number(rule.value));
			case "other": return answer.includes(other);
		}
		return false;
	}
	for (const form of document.querySelectorAll(".answer-fields")) {
		const questions = [...form.querySelectorAll("[data-question]")].map(box => {
			const rules = JSON.parse(box.dataset.rules || "[]");
			return {box, rules:rules.filter(r=>!r.choice), filters:rules.filter(r=>r.choice),
				inputs:[...box.querySelectorAll("input,select,textarea")]};
		});
		function update() {
			const seen = new Map();
			for (const { box, rules, filters, inputs } of questions) {
				const active = !rules.length || (box.dataset.any ? rules.some(r=>matches(r,seen)) : rules.every(r=>matches(r,seen)));
				box.hidden = box.disabled = !active;
				if (!active) continue;
				const values = [];
				for (const field of inputs) {
					if (filters.length && !field.name.endsWith(".other")) {
						const filter = filters.find(r=>r.choice===field.value);
						field.disabled = !!filter && !matches(filter,seen);
						field.closest("label").hidden = field.disabled;
						if (field.disabled) continue;
					}
					if (field.name.endsWith(".other")) {
						field.required = values.includes(other);
						continue;
					}
					if (box.dataset.required && field.type !== "checkbox") field.required = true;
					if (["radio","checkbox"].includes(field.type) && !field.checked) continue;
					if (field.value.trim()) values.push(field.value.trim());
				}
				seen.set(box.dataset.question,values);
			}
		}
		form.addEventListener("input", e => {
			const input = e.target;
			if (input.name.endsWith(".other") && input.value.trim())
				input.closest(".write-in").querySelector("input").checked = true;
			update();
		});
		form.addEventListener("change", update);
		window.addEventListener("pageshow",update);
		update();
	}
	const editor = document.querySelector("#form-editor");
	if (!editor) return;
	const criteria = editor.querySelector("[name=criteria]");
	const reset = editor.querySelector("[value=defaults]");
	const open = editor.querySelector("[name=access][value=open]");
	function toggleCriteria() {
		reset.hidden = !open.checked || criteria.value.trim()===criteria.dataset.default;
	}
	criteria.addEventListener("input",toggleCriteria);
	for (const access of editor.querySelectorAll("[name=access]")) {
		access.addEventListener("change",()=>{
			if (!open.checked && criteria.value.trim()===criteria.dataset.default) criteria.value="";
			if (open.checked && !criteria.value.trim()) criteria.value=criteria.dataset.default;
			toggleCriteria();
		});
	}
	reset.addEventListener("click",event=>{
		event.preventDefault();
		criteria.value=criteria.dataset.default;
		criteria.focus();
		toggleCriteria();
	});
	toggleCriteria();
	const questions = [...editor.querySelectorAll(".question-editor")];
	const options = box => questions.includes(box) ? box.querySelector(".question-options textarea").value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean) : [];
	function button(text, label, onClick) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "as-link";
		b.textContent = text;
		b.setAttribute("aria-label",label);
		b.addEventListener("click",onClick);
		return b;
	}

	// Keep the textarea as the only posted list, including when pasting several lines.
	for (const box of questions) {
		const area = box.querySelector(".question-options textarea");
		const type = box.querySelector(".question-type");
		const panel = document.createElement("div");
		panel.className = "choice-rows";
		const rows = document.createElement("div");
		const toggle = button(editor.dataset.list,editor.dataset.list,()=>{
			if (rows.hidden) render(options(box));
			else {
				rows.hidden = add.hidden = true;
				area.hidden = false;
				toggle.textContent = editor.dataset.add;
				toggle.setAttribute("aria-label",toggle.textContent);
				area.focus();
			}
		});
		const values = () => [...rows.querySelectorAll("input")].map(field=>field.value);
		const add = button("+ "+editor.dataset.add,editor.dataset.add,()=>{
			render([...values(),""]);
			rows.lastElementChild.querySelector("input").focus();
		});
		panel.append(rows,add,toggle);
		area.after(panel);
		function sync() {
			area.value = values().join("\n");
			area.dispatchEvent(new Event("change",{bubbles:true}));
		}
		function render(items) {
			const choices = items.length ? items : ["",""];
			rows.replaceChildren();
			for (const [i,text] of choices.entries()) {
				const row = document.createElement("div");
				const input = document.createElement("input");
				input.placeholder = editor.dataset.option.replace("#",String(i+1));
				input.setAttribute("aria-label",input.placeholder);
				input.value = text;
				input.maxLength = 120;
				input.addEventListener("input",sync);
				input.addEventListener("keydown",event=>{
					if (event.key!=="Enter" || event.isComposing) return;
					event.preventDefault();
					if (row.nextElementSibling) row.nextElementSibling.querySelector("input").focus();
					else if (!add.hidden) add.click();
				});
				input.addEventListener("paste",event=>{
					const pasted = event.clipboardData.getData("text/plain").split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
					if (pasted.length<2) return;
					event.preventDefault();
					const next = values();
					next.splice(i,1,...pasted);
					render(next.filter(Boolean));
					sync();
				});
				const remove = button("×",editor.dataset.remove+" · "+input.placeholder,()=>{
					const next = values();
					next.splice(i,1);
					render(next);
					sync();
					rows.children[Math.min(i,rows.children.length-1)].querySelector("input").focus();
				});
				row.append(input,remove);
				rows.append(row);
			}
			area.hidden = true;
			rows.hidden = false;
			add.hidden = choices.length>=20;
			toggle.textContent = editor.dataset.list;
			toggle.setAttribute("aria-label",toggle.textContent);
		}
		function prepare() {
			const editRows = ["single","multiple","rank"].includes(type.value);
			panel.hidden = !editRows;
			area.hidden = editRows;
			area.previousElementSibling.hidden = editRows;
			if (editRows) render(options(box));
		}
		type.addEventListener("change",prepare);
		prepare();
	}

	for (const target of editor.querySelectorAll(".choice-condition select")) {
		const parent = target.closest(".question-editor");
		parent.querySelector(".question-options").addEventListener("change",()=>{
			const value = target.value;
			const values = options(parent);
			if (!values.includes(value)) values.unshift(value);
			target.replaceChildren(...values.map(v=>new Option(v,v)));
			target.value = value;
		});
	}

	for (const rule of editor.querySelectorAll(".expert-rule")) {
		const [source,op] = rule.querySelectorAll("select");
		const input = rule.querySelector("input");
		const choices = document.createElement("select");
		choices.setAttribute("aria-label",input.getAttribute("aria-label"));
		choices.addEventListener("change",()=>{ input.value = choices.value; });
		input.after(choices);
		function updateRule() {
			const parent = questions.find(q=>q.querySelector("[name=question]").value===source.value);
			if (!parent) return;
			const kind = parent.querySelector(".question-type").value;
			const format = parent.querySelector(".expert-format").value;
			const numeric = kind==="text" && format==="number";
			const choice = ["single","multiple","matrix"].includes(kind);
			const scale = ["stars","scale"].includes(kind);
			const allowed = ["answered","empty"];
			if (choice || scale || numeric) allowed.push("is","not");
			if (["single","multiple"].includes(kind) && parent.querySelector(".allow-other input").checked) allowed.push("other");
			if (kind==="text" && ["long","short"].includes(format)) allowed.push("contains");
			if (scale || numeric) allowed.push("above","below");
			for (const option of op.options) option.hidden = option.disabled = !allowed.includes(option.value);
			if (!allowed.includes(op.value)) op.value="answered";
			const skip = ["other","answered","empty"].includes(op.value);
			input.hidden = skip || choice || scale;
			choices.hidden = skip || (!choice && !scale);
			if (choices.hidden) return;
			const values = scale ? Array.from({length:kind==="stars"?5:11},(_,i)=>String(kind==="stars"?i+1:i)) :
				options(parent);
			choices.replaceChildren(new Option("–",""),...values.map(v=>new Option(v,v)));
			if (values.includes(input.value)) choices.value=input.value;
			else input.value="";
		}
		source.addEventListener("change",()=>{ input.value=""; });
		editor.addEventListener("change",updateRule);
		updateRule();
	}
})();
