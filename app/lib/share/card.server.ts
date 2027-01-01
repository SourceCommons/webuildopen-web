import { initWasm, Resvg } from "@resvg/resvg-wasm";
import wasm from "@resvg/resvg-wasm/index_bg.wasm";
import mark from "../../../public/mark.svg?raw";
import { drawingSvg } from "../domain/drawings";
import type { ItemType, Lang } from "../domain/types";
import { t } from "../i18n/messages";
import bold from "./bricolage.ttf?inline";
import medium from "./bricolage-medium.ttf?inline";
import { layout, widthOf } from "./layout";

let ready: Promise<void> | undefined;
const family = "Bricolage Grotesque 96pt ExtraBold";
const fontBuffers = [bold, medium].map(font => Uint8Array.from(atob(font.split(",")[1]!), c => c.charCodeAt(0)));

const colours = {
	project: "#689bff", code: "#48df96", data: "#ff89be", api: "#45d9ed", model: "#bc99ff",
	standard: "#bac5d2", missing: "#b94646", build: "#f2a33a", closed: "#c9ced3", person: "#ff9075", organization: "#aadaff",
	community: "#e0ef65", topic: "#bcd4e6", site: "#ffcd00",
} satisfies Record<ItemType | "missing" | "build" | "closed" | "community" | "topic" | "site", string>;

type Picture = { portrait: string } | { drawing: number } | { screenshot: string };
interface Card {
	lang: Lang;
	kind: keyof typeof colours;
	title: string;
	description: string;
	picture?: Picture;
}

function illustration(picture: Picture) {
	if ("drawing" in picture) {
		return drawingSvg(picture.drawing).replace("<svg ", '<svg x="680" y="120" width="374" height="374" ');
	}
	if ("portrait" in picture) {
		return `<clipPath id="portrait"><circle cx="867" cy="307" r="187"/></clipPath>
			<image x="680" y="120" width="374" height="374" preserveAspectRatio="xMidYMid slice" clip-path="url(#portrait)" xlink:href="${picture.portrait}"/>`;
	}
	const bounds = 'x="630" y="177" width="464" height="261"';
	return `<clipPath id="screen"><rect ${bounds} rx="14"/></clipPath>
		<image ${bounds} preserveAspectRatio="xMidYMid slice" clip-path="url(#screen)" xlink:href="${picture.screenshot}"/>`;
}

function escape(value: string) {
	return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

const lines = (values: string[], y: number, size: number, step: number) => values.map((text, i) =>
		`<text x="98" y="${y + i * step}" font-size="${size}">${escape(text)}</text>`
	).join("");

export function cardSvg({ lang, kind, title, description, picture }: Card) {
	// The picture already says that a page is someone's.
	const label = kind === "person" ? "" : t(lang, kind === "community" || kind === "topic" ? `facts.${kind}` : kind === "site" ? "site.name" : `tag.${kind}`).toUpperCase();
	const action = t(lang, "share.more");
	const { head, body } = layout(title, description, !!picture);
	const height = head.lines.length * head.size + (body.lines.length ? 16 + body.lines.length * body.step : 0);
	const top = Math.round(299 - height / 2);
	const buttonWidth = Math.ceil(widthOf(action, 27)) + 46;
	const buttonX = (picture ? 606 : 1082) - buttonWidth;
	const logo = mark.replace("<svg ", '<svg x="98" y="461" width="66" height="66" ');
	return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630">
		<rect width="1200" height="630" fill="${colours[kind]}"/>
		<rect x="74" y="72" width="1072" height="506" rx="16"/>
		<rect x="56" y="54" width="1072" height="506" rx="16" fill="white" stroke="black" stroke-width="4"/>
		${picture ? illustration(picture) : ""}
		<g font-family="${family}">
			${label && `<rect x="98" y="96" width="${Math.ceil(widthOf(label, 19)) + 32}" height="38" rx="8" fill="${colours[kind]}"/>
			<text x="114" y="122" font-size="19" fill="${kind === "missing" ? "white" : "black"}">${label}</text>`}
			<g letter-spacing="-0.4">${lines(head.lines, top + Math.round(head.size * .81), head.size, head.size)}</g>
			<g fill="#474747" font-family="Bricolage Medium">
				${lines(body.lines, top + head.lines.length * head.size + 16 + body.size, body.size, body.step)}
			</g>
			${logo}
			<rect x="${buttonX}" y="465" width="${buttonWidth}" height="58" rx="9"/>
			<text x="${buttonX + buttonWidth / 2}" y="503" text-anchor="middle" fill="white" font-size="27">${action}</text>
		</g>
	</svg>`;
}

export async function shareCard(card: Card) {
	await (ready ??= initWasm(wasm).catch((error) => {
		// Vite may reload the card template without reloading the renderer.
		if (!import.meta.env.DEV || !(error instanceof Error) || !error.message.startsWith("Already initialized.")) throw error;
	}));
	const scene = new Resvg(cardSvg(card), { font: { fontBuffers, defaultFontFamily: family } });
	try {
		const image = scene.render();
		try {
			return new Response(image.asPng().slice(), { headers: {
				"Content-Type": "image/png", "Cache-Control": "private, no-store",
			} });
		} finally { image.free(); }
	} finally { scene.free(); }
}
