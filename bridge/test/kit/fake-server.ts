export type Call = { method: string; path: string; query: URLSearchParams; body: unknown; headers: Headers };
export type Handler = (call: Call, match: RegExpMatchArray) => Response | unknown | Promise<Response | unknown>;

/**
 * A local HTTP server that records every call and answers from a route table, standing in
 * for GitHub's or Fabro's API. Routes are "METHOD /path" with regex path segments; a handler
 * returns a Response, or a value sent as JSON. Unmatched calls get a 404, and are recorded too.
 */
export function fakeServer(routes: Record<string, Handler> = {}) {
  const calls: Call[] = [];
  const table = new Map<string, Handler>(Object.entries(routes));
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const url = new URL(request.url);
      const text = await request.text();
      let body: unknown = text;
      try {
        body = text ? JSON.parse(text) : undefined;
      } catch {}
      const call: Call = { method: request.method, path: url.pathname, query: url.searchParams, body, headers: request.headers };
      calls.push(call);
      for (const [key, handler] of table) {
        const [method, pattern] = key.split(" ", 2);
        const match = url.pathname.match(new RegExp(`^${pattern}$`));
        if (method === request.method && match) {
          const result = await handler(call, match);
          return result instanceof Response ? result : Response.json(result ?? {});
        }
      }
      return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    },
  });
  return {
    url: `http://127.0.0.1:${server.port}`,
    calls,
    /** Adds or replaces a route. */
    route(key: string, handler: Handler) {
      table.set(key, handler);
    },
    callsTo(method: string, path: RegExp | string) {
      return calls.filter((c) => c.method === method && (typeof path === "string" ? c.path === path : path.test(c.path)));
    },
    stop() {
      server.stop(true);
    },
  };
}

export type FakeServer = ReturnType<typeof fakeServer>;
