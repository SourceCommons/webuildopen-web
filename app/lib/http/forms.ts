import { data } from "react-router";
import { z } from "zod";
import { DomainError } from "../domain/errors";
import { LIMITS, type TextLimits } from "../domain/limits";
import { guessLang } from "../domain/text";
import { parseSpaces } from "../domain/spaces";
import { RESOURCE_TYPES, WRITING_LANGS } from "../domain/types";
import { completeUrl, parseHttpsUrl } from "../domain/urls";
import type { MessageKey, Params } from "../i18n/messages";
import type { LimitedAction } from "../rate-limit/types";
import type { Services } from "../services.server";

/** An explained refusal, ready to be shown next to a field or above a form. */
export interface FormError {
	key: MessageKey;
	params?: Params;
}
export type FormErrors = Record<string, FormError>;

const MAX_BODY_BYTES = 64 * 1024;

/** Only signed-in people can send pictures. */
export function readIllustratedForm(request: Request, services: Services) {
	const upload = services.user && request.headers.get("Content-Type")?.startsWith("multipart/form-data");
	return readForm(request, services, MAX_BODY_BYTES + (upload ? LIMITS.photoBytes : 0));
}

/** Reads a form after checking its size and its token. */
export async function readForm(request: Request, services: Services, maxBytes = MAX_BODY_BYTES): Promise<FormData> {
	const length = Number(request.headers.get("Content-Length") ?? 0);
	if (length > maxBytes) throw data(null, { status: 413 });
	const form = await request.formData();
	if (!services.session.matchesCsrfToken(form.get("csrf"))) throw data({ expired: true }, { status: 403 });
	return form;
}

/** Refuses bursts, once a limiter is plugged in. */
export async function checkRate(services: Services, action: LimitedAction): Promise<void> {
	const visitor = services.user?.id ?? "anonymous";
	if (!(await services.limiter.allow(visitor, action))) throw new DomainError("error.too_fast");
}

const isAllowedChar = (char: string) => {
	const code = char.codePointAt(0) ?? 0;
	// Control characters, and the ones that reverse the direction of a text.
	return !(
		(code < 0x20 && char !== "\n") || (code >= 0x7f && code <= 0x9f) ||
		(code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)
	);
};

function clean(value: string): string {
	return [...value.replace(/\r\n?/g, "\n").normalize("NFC")].filter(isAllowedChar).join("").trim();
}

const required = (key: MessageKey) => ({ error: key });

/** One line of plain text. */
export function line(max: number, missing?: MessageKey) {
	const text = z
		.string()
		.transform((value) => clean(value).replace(/\s+/g, " "))
		.pipe(z.string().max(max, { error: "error.too_long" }));
	return missing ? text.pipe(z.string().min(1, required(missing))) : text;
}

/** Plain text on several lines. */
export function paragraphs(max: number, missing?: MessageKey) {
	const text = z
		.string()
		.transform((value) => clean(value).replace(/\n{3,}/g, "\n\n"))
		.pipe(z.string().max(max, { error: "error.too_long" }));
	return missing ? text.pipe(z.string().min(1, required(missing))) : text;
}

/** Text to copy, such as a prompt: tabs and blank lines stay where they are. */
export function verbatim(max: number, missing: MessageKey) {
	return z.string()
		.transform((value) => value.split("\t").map((part) => [...part.replace(/\r\n?/g, "\n")].filter(isAllowedChar).join("")).join("\t").replace(/^\s*\n/, "").trimEnd())
		.pipe(z.string().max(max, { error: "error.too_long" }))
		.pipe(z.string().min(1, required(missing)));
}

/** An https address, or null when the field is empty. */
export function address(limits: TextLimits, missing?: MessageKey) {
	return z.string().transform((value, context): string | null => {
		const text = value.trim();
		if (!text) {
			if (missing) context.addIssue({ code: "custom", message: missing });
			return null;
		}
		const url = parseHttpsUrl(completeUrl(text));
		if (!url || url.length > limits.url) {
			context.addIssue({ code: "custom", message: "error.url" });
			return null;
		}
		return url;
	});
}

/** Ticked communities and typed ones travel together, as names between commas. */
export function joinPickedSpaces(form: FormData): void {
	const names = [...form.getAll("picked"), form.get("spaces")].filter((name) => typeof name === "string" && name.trim() !== "");
	form.set("spaces", names.join(", "));
	form.delete("picked");
}

/** Boxes of one list travel as one value, like a list of names. */
export function joinBoxes(form: FormData, name: string, into = name): void {
	if (!form.has(name)) return;
	const ticked = form.getAll(name).filter((value) => typeof value === "string" && value !== "");
	form.delete(name);
	form.set(into, ticked.join(","));
}

/** Names of spaces, between commas. */
export const spaceNames = z.string().transform((text, context): string[] => {
	try {
		return parseSpaces(clean(text));
	} catch (error) {
		if (!(error instanceof DomainError)) throw error;
		context.addIssue({ code: "custom", message: error.key, params: error.params });
		return [];
	}
});

export const writingLang = z.enum(WRITING_LANGS, { error: "error.choice" });
export const languageChoice = z.enum(["auto", ...WRITING_LANGS], { error: "error.choice" });

/** Use the final text, including edits made after importing a repository. */
export function textLanguage(choice: z.infer<typeof languageChoice>, text: string) {
	return choice === "auto" ? guessLang(text) ?? undefined : choice;
}
export const resourceType = z.enum(RESOURCE_TYPES, { error: "error.type" });
/** What a project lets others reuse, between commas. Unknown words are left out. */
export const resourceTypes = z.string().transform((text) => RESOURCE_TYPES.filter((type) => text.split(",").includes(type)));

/** Checks the fields of a form. Repeated fields are read as lists. */
export function parseForm<Schema extends z.ZodObject>(
	schema: Schema,
	form: FormData,
): { value: z.output<Schema>; errors: null } | { value: null; errors: FormErrors } {
	const raw: Record<string, unknown> = {};
	for (const [name, field] of Object.entries(schema.shape)) {
		const values = form.getAll(name).filter((value) => typeof value === "string");
		raw[name] = field instanceof z.ZodArray ? values : (values[0] ?? "");
	}
	const result = schema.safeParse(raw);
	if (result.success) return { value: result.data, errors: null };
	const errors: FormErrors = {};
	for (const issue of result.error.issues) {
		const name = String(issue.path[0]);
		errors[name] ??= {
			key: issue.message as MessageKey,
			...(issue.code === "too_big" ? { params: { max: Number(issue.maximum) } } : {}),
			...(issue.code === "custom" && issue.params ? { params: issue.params as Params } : {}),
		};
	}
	return { value: null, errors };
}

/** What the person typed, to fill the form again after a refusal. */
export function typedValues(form: FormData): Record<string, string> {
	const values: Record<string, string> = {};
	for (const [name, value] of form) {
		if (typeof value === "string" && name !== "csrf") values[name] = value;
	}
	return values;
}

/** Runs a change, and turns an explained refusal into something to show. */
export async function attempt<T>(
	run: () => Promise<T>,
): Promise<{ value: T; error: null } | { value: null; error: FormError }> {
	try {
		return { value: await run(), error: null };
	} catch (error) {
		if (error instanceof DomainError) {
			return { value: null, error: { key: error.key, params: error.params } };
		}
		throw error;
	}
}
