const CACHE = "voice-memo-pwa-v2";

const PRECACHE_URLS = [
  "/",
  "/index.html",
  "/manifest.json",
  "/favicon.svg",
  "/apple-touch-icon.png",
  "/icon-192.png",
  "/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url)));
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isNavigation =
    event.request.mode === "navigate" ||
    (event.request.destination || "") === "document";

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);

      if (isNavigation) {
        try {
          const res = await fetch(event.request);
          if (res.ok && res.type === "basic") {
            try {
              await cache.put(event.request, res.clone());
            } catch {
              /* quota */
            }
          }
          return res;
        } catch {
          const shell =
            (await cache.match("/index.html")) || (await cache.match("/"));
          if (shell) return shell;
          return new Response("Offline — open this app once online first.", {
            status: 503,
            statusText: "Service Unavailable",
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
      }

      const cached = await cache.match(event.request);
      if (cached) return cached;

      try {
        const res = await fetch(event.request);
        if (res.ok && res.type === "basic") {
          try {
            await cache.put(event.request, res.clone());
          } catch {
            /* quota */
          }
        }
        return res;
      } catch {
        return new Response("", {
          status: 503,
          statusText: "Offline",
        });
      }
    })()
  );
});
