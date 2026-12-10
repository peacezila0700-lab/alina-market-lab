const CACHE_NAME = "alina-pwa-v14";
const SHELL_ASSETS = ["./", "./index.html", "./pro_v5.js", "./manifest.json", "./app-icon.svg"];
const HEAVY_JSON_PAT = /(?:live_bot_league|live_bots|indicator_arena|\/arena)\.json$/i;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Network-first so GitHub Pages JSON and app updates are always fresh
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const isJson = url.pathname.endsWith(".json");
          const cLen = Number(res.headers.get("content-length") || "0");
          const skipHeavy = isJson && (HEAVY_JSON_PAT.test(url.pathname) || cLen > 300000);
          if (!skipHeavy && (url.pathname.endsWith(".html") || url.pathname.endsWith(".js") || url.pathname.endsWith(".svg") || isJson)) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
