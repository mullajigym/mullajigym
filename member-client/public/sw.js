// Cache only the public member shell/assets. Private API/club responses never enter Cache Storage.
const shellCache = "mullaji-public-shell-v2";
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/")
  )
    return;
  if (url.pathname.startsWith("/club-records/")) {
    if (event.request.mode === "navigate")
      event.respondWith(
        fetch(event.request)
          .then(response => {
            if (response.status >= 500) throw new Error("Club unavailable");
            return response;
          })
          .catch(() =>
            Response.redirect(
              new URL("/#/attendance", self.location.origin).href
            )
          )
      );
    return;
  }
  const navigation =
    event.request.mode === "navigate" &&
    (url.pathname === "/" ||
      /^\/attendance\/tap\/[a-f0-9]{64}$/.test(url.pathname));
  const asset =
    url.pathname.startsWith("/assets/") &&
    /\.(js|css|png|webp|svg|woff2|json|wav)$/.test(url.pathname);
  if (!navigation && !asset) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(shellCache),
        key = navigation ? "/" : event.request;
      try {
        const response = await fetch(event.request);
        if (navigation && response.status >= 500)
          throw new Error("Member shell unavailable");
        if (
          response.ok &&
          (!navigation ||
            response.headers.get("content-type")?.includes("text/html"))
        )
          await cache.put(key, response.clone());
        return response;
      } catch (error) {
        const saved = await cache.match(key);
        if (saved) return saved;
        throw error;
      }
    })()
  );
});
self.addEventListener("install", event =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(shellCache),
        response = await fetch("/");
      if (!response.ok) throw new Error("Member shell unavailable.");
      const html = await response.clone().text();
      const assets = [
        ...html.matchAll(/(?:src|href)="(\/assets\/[^"?]+\.(?:js|css))"/g),
      ].map(match => match[1]);
      // Install the HTML and its matching bundles together before permitting offline reload.
      await cache.addAll(assets);
      await cache.put("/", response);
      await self.skipWaiting();
    })()
  )
);
self.addEventListener("activate", event =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("mullaji-public-shell-") && key !== shellCache)
          await caches.delete(key);
      await self.clients.claim();
    })()
  )
);
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const kind = event.notification.data?.kind;
  const route =
    kind === "WATER" || kind === "PROTEIN"
      ? "nutrition"
      : kind === "WORKOUT"
        ? "gym"
        : kind === "MEASUREMENT"
          ? "progress"
          : "home";
  event.waitUntil(self.clients.openWindow("/#/" + route));
});
