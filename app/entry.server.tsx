import { renderToReadableStream } from "react-dom/server";
import { type EntryContext, ServerRouter } from "react-router";

/** Pages are complete HTML: they are sent once ready, without client-side hydration. */
export default async function handleDocument(
	request: Request,
	status: number,
	headers: Headers,
	routerContext: EntryContext,
): Promise<Response> {
	headers.set("Content-Type", "text/html; charset=utf-8");
	if (request.method === "HEAD") return new Response(null, { status, headers });

	let failed = false;
	const body = await renderToReadableStream(
		<ServerRouter context={routerContext} url={request.url} />,
		{
			signal: request.signal,
			onError(error) {
				failed = true;
				console.error(error);
			},
		},
	);
	await body.allReady;
	return new Response(body, { status: failed ? 500 : status, headers });
}
