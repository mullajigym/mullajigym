// Cloudflare Pages advanced-mode worker. No database secrets belong here.
function uncachedHtml(response) {
  const output = new Response(response.body, response);
  output.headers.set("Cache-Control", "no-store");
  return output;
}
export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);
    if (!incoming.pathname.startsWith("/api/")) {
      const html =
        request.method === "GET" &&
        request.headers.get("accept")?.includes("text/html");
      // Pages may supply the root SPA as a 200 fallback. Select the retained
      // workspace explicitly instead of relying on a 404 for nested URLs.
      const workspace =
        incoming.pathname === "/club-records" ||
        incoming.pathname.startsWith("/club-records/");
      const retiredTag =
        /^\/attendance\/tap\/(check-in|check-out)\/[a-f0-9]{64}$/.test(
          incoming.pathname
        );
      if (html && (workspace || retiredTag))
        return uncachedHtml(await env.ASSETS.fetch(
          new Request(new URL("/club-records/", incoming), request)
        ));
      const result = await env.ASSETS.fetch(request);
      if (
        result.status === 404 &&
        request.method === "GET" &&
        request.headers.get("accept")?.includes("text/html")
      )
        return uncachedHtml(await env.ASSETS.fetch(
          new Request(
            new URL(
              incoming.pathname.startsWith("/club-records")
                ? "/club-records/"
                : "/",
              incoming
            ),
            request
          )
        ));
      return html ? uncachedHtml(result) : result;
    }
    let api;
    try {
      api = new URL(env.API_ORIGIN);
      if (
        api.protocol !== "https:" ||
        api.username ||
        api.password ||
        api.pathname !== "/" ||
        api.search ||
        api.hash ||
        api.origin === incoming.origin
      )
        throw Error();
    } catch {
      return Response.json(
        { error: "The gym API is not configured." },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
    const origin = request.headers.get("origin");
    if (
      !["GET", "HEAD"].includes(request.method) &&
      origin &&
      origin !== incoming.origin
    )
      return Response.json(
        { error: "Request origin is not allowed." },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    const upstream = new URL(incoming.pathname + incoming.search, api);
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.delete("x-forwarded-host");
    headers.delete("x-forwarded-proto");
    try {
      const response = await fetch(
        new Request(upstream, {
          method: request.method,
          headers,
          body: ["GET", "HEAD"].includes(request.method)
            ? undefined
            : request.body,
          duplex: "half",
          redirect: "manual",
        })
      );
      const output = new Response(response.body, response);
      output.headers.set("Cache-Control", "no-store");
      return output; // Host-only HttpOnly session cookies become frontend cookies.
    } catch {
      return Response.json(
        { error: "The gym API is temporarily unavailable. Please try again." },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }
  },
};
