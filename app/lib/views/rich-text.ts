import { tasksOf } from "../domain/tasks";
import { fold } from "../domain/text";
import type { ItemRef } from "./present";

/**
 * Recognise @mentions, https addresses and [[page names]] in plain messages and in the
 * text fragments of a Markdown document.
 */
type RawSegment =
	| { kind: "text"; text: string }
	| { kind: "url"; href: string }
	| { kind: "name"; name: string };

export type Segment =
	| { kind: "text"; text: string }
	| { kind: "url"; href: string }
	| { kind: "item"; label: string; ref: ItemRef };

/** The same text without the brackets around the pages it names. */
export function withoutBrackets(text: string): string {
	return text.replace(/\[\[([^\]]+)\]\]/gu, "$1");
}

const LINK = /\x60[^\x60]*\x60|(?<![\p{L}\p{N}_/@.-])@[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*(?![\p{L}\p{N}_@-])|\[\[([^[\]\n]{1,100})\]\]|https:\/\/[^\s<>"'«»()[\]{}]+/gu;

function parse(text: string): RawSegment[] {
	const segments: RawSegment[] = [];
	let last = 0;
	const addText = (part: string) => {
		if (part) segments.push({ kind: "text", text: part });
	};
	for (const match of text.matchAll(LINK)) {
		addText(text.slice(last, match.index));
		last = match.index + match[0].length;
		if (match[0].startsWith("\x60")) {
			addText(match[0]);
			continue;
		}
		if (match[0].startsWith("@")) {
			segments.push({ kind: "name", name: match[0] });
			continue;
		}
		if (match[1] !== undefined) {
			segments.push({ kind: "name", name: match[1].trim() });
			continue;
		}
		// The full stop that ends a sentence is not part of the address.
		const href = match[0].replace(/[.,;:!?…]+$/u, "");
		if (URL.canParse(href)) segments.push({ kind: "url", href });
		else addText(href);
		addText(match[0].slice(href.length));
	}
	addText(text.slice(last));
	return segments;
}

/** Page names mentioned in these texts, to look them all up at once. */
export function namesIn(texts: string[]): string[] {
	const names = texts.flatMap(parse).flatMap((part) => (part.kind === "name" ? [part.name] : []));
	return [...new Set(names)];
}

export type NameLookup = (name: string) => ItemRef | undefined;

export function lookupIn(refs: Iterable<readonly [title: string, ref: ItemRef]>): NameLookup {
	const byName = new Map([...refs].map(([title, ref]) => [fold(title), ref]));
	return (name) => byName.get(fold(name));
}

/** A name that leads nowhere is shown as plain text, without its brackets. */
export function resolve(text: string, lookup: NameLookup): Segment[] {
	return parse(text).map((part): Segment => {
		if (part.kind !== "name") return part;
		const ref = lookup(part.name);
		return ref ? { kind: "item", label: part.name.startsWith("@") ? "@" + ref.title : part.name, ref } : { kind: "text", text: part.name };
	});
}

/** Older lists have no bullets. Keep explicit Markdown blocks intact. */
export function asListMarkdown(text: string): string {
	// Once a task is ticked, the other lines are tasks too, with or without a bullet.
	if (/^\s*[-*+] \[[xX]\]/m.test(text)) {
		const tasks = tasksOf(text);
		if (tasks) return tasks.map(({ label, done }) => `- [${done ? "x" : " "}] ${label}`).join("\n");
	}
	if (/^ {0,3}(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|(?:=+|-+)\s*$|>|~~~|\x60{3}|\|)|\n\s*\n/m.test(text)) return text;
	return text.split("\n").filter((line) => line.trim()).map((line) => "- " + line.trim()).join("\n");
}
