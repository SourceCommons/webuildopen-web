import { DurableObject } from "cloudflare:workers";

/** One per account. The socket only asks the browser to check for changes.
 * No content, identifiers, session credentials or read receipts are sent. */
export class MailSignal extends DurableObject {
	override async fetch(request: Request) {
		if (request.method === "POST") {
			for (const socket of this.ctx.getWebSockets()) {
				try { socket.send("changed"); } catch { /* tab closed */ }
			}
			return new Response(null, { status: 204 });
		}
		const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
		this.ctx.acceptWebSocket(server);
		return new Response(null, { status: 101, webSocket: client });
	}

	override webSocketMessage(socket: WebSocket) {
		socket.close(1008, "Receive only");
	}

	override webSocketClose(socket: WebSocket) {
		socket.close(1000);
	}
}
