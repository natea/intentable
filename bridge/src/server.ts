import type { Bridge } from "./bridge";

/**
 * The bridge's whole public surface: `POST /webhook` for GitHub and `GET /health`, which says
 * only `ok`. Everything else is a 404, since Funnel sends the whole port here.
 */
export function requestHandler(bridge: Pick<Bridge, "handle">): (request: Request) => Promise<Response> {
  return async (request) => {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/webhook") return (await bridge.handle(request)).response;
    if (request.method === "GET" && url.pathname === "/health") return new Response("ok");
    return new Response("not found", { status: 404 });
  };
}
