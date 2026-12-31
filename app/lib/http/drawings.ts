import { drawingNamed, drawingSvg } from "../domain/drawings";

/** Answers "/drawings/BlueLupus.svg" without looking at who asks. Null for any other address. */
export function drawingResponse(pathname: string): Response | null {
	const number = drawingNamed(/^\/drawings\/([A-Za-z]+)\.svg$/.exec(pathname)?.[1] ?? "");
	if (number === undefined) return null;
	return new Response(drawingSvg(number), {
		headers: {
			"Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=2592000",
			"Content-Security-Policy": "default-src 'none'", "X-Content-Type-Options": "nosniff",
		},
	});
}
