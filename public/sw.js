const CACHE_NAME = "alina-pwa-v28";
const STATIC_ICON_ASSETS = [
  "./manifest.json",
  "./app-icon.svg",
  "./pwa-192x192.png",
  "./pwa-512x512.png",
  "./pwa-maskable-512x512.png",
  "./apple-touch-icon.png",
];
const ALL_API_PAT = /(?:^|\/)api\//i;
const STATIC_ASSET_PAT = /(?:^|\/)(?:manifest\.json|app-icon\.svg|pwa-192x192\.png|pwa-512x512\.png|pwa-maskable-512x512\.png|apple-touch-icon\.png)$/i;

function isValidResponseType(pathname, res) {
  if (!res || res.status !== 200) return false;
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (pathname.endsWith(".js")) return ct.includes("javascript") || ct.includes("ecmascript");
  if (pathname.endsWith(".json")) return ct.includes("json");
  if (pathname.endsWith(".svg")) return ct.includes("svg");
  if (pathname.endsWith(".png")) return ct.includes("image/png");
  return true;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.allSettled(STATIC_ICON_ASSETS.map((asset) => cache.add(asset))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept Vite dev/HMR, TS source modules, service worker script, or ANY /api/* routes (including /api/v1/*)
  if (
    url.pathname.endsWith("/sw.js") ||
    url.pathname.includes("/@") ||
    url.pathname.includes("/node_modules/") ||
    url.pathname.includes("/src/") ||
    ALL_API_PAT.test(url.pathname)
  ) {
    return;
  }

  // Navigation & HTML shell: Network-First so new Vite builds never serve stale index.html chunk hashes
  if (req.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("/index.html")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          return cached || new Response("Offline", { status: 503 });
        })
    );
    return;
  }

  // Static manifest & icon assets: Cache-First with background refresh
  if (STATIC_ASSET_PAT.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const validCached = cached && isValidResponseType(url.pathname, cached) ? cached : null;
        const netPromise = fetch(req)
          .then((res) => {
            if (isValidResponseType(url.pathname, res)) {
              cache.put(req, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => null);
        return validCached || (await netPromise) || new Response("Offline", { status: 503 });
      })
    );
  }
});
