import type { Lang } from "../domain/types";
import { t } from "./messages";

const keys = ["email","github","x","review"] as const;
type Criterion = typeof keys[number];

export const defaultCriteria = (lang:Lang) => keys.map(k=>t(lang,`expert.default.${k}`)).join("\n");

const defaults = new Map<string,Criterion>();
for (const lang of ["fr","en"] as const) {
	for (const key of keys) defaults.set(t(lang,`expert.default.${key}`),key);
}

/** Unchanged lines keep their icon and human translation, even after reordering. */
export function criterion(line:string) {
	return defaults.get(line.trim());
}

export function criteriaValue(text:string) {
	const lines = text.replace(/\r\n/g,"\n").trim();
	return lines===defaultCriteria("fr") || lines===defaultCriteria("en") ? "" : lines;
}

export function criteriaLines(text:string,language:Lang,translation?:string) {
	const source = text.split(/\r?\n/);
	const translated = translation?.split(/\r?\n/);
	return source.map((line,i)=>{
		const key = criterion(line);
		const copy = key ? t(language,`expert.default.${key}`) : translated?.length===source.length ? translated[i]! : line;
		return {key,copy};
	});
}
