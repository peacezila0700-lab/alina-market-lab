const CACHE_NAME = "alina-pwa-v24";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./pro_v5.js",
  "./js/alina-market-bus.js",
  "./js/alina-quant-worker.js",
  "./js/alina-vault-sync.js",
  "./js/alina-quant-suite.js",
  "./js/alina-markets-invest.js",
  "./js/alina-news-research.js",
  "./js/alina-ux-ops.js",
  "./js/alina-autopilot.js",
  "./js/alina-twin-lab.js",
  "./js/alina-quant-experiments.js",
  "./js/alina-institutional-ai-audit.js",
  "./js/alina-hedging-dual-lab.js",
  "./js/alina-200-audit-viewer.js",
  "./js/alina-institutional-console.js",
  "./manifest.json",
  "./app-icon.svg",
  "./pwa-192x192.png",
  "./pwa-512x512.png",
  "./pwa-maskable-512x512.png",
  "./apple-touch-icon.png",
];
const HEAVY_JSON_PAT = /(?:live_bot_league|live_bots|indicator_arena|\/arena)\.json$/i;
const DYNAMIC_API_PAT = /^\/api\/(?:gemini|paper|verify|options)\b/i;
const SHELL_PAT = /(?:\/|index\.html|pro_v5\.js|alina-(?:market-bus|quant-worker|vault-sync|quant-suite|markets-invest|news-research|ux-ops|autopilot|twin-lab|quant-experiments|institutional-ai-audit|hedging-dual-lab|200-audit-viewer|institutional-console)\.js|manifest\.json|app-icon\.svg|pwa-192x192\.png|pwa-512x512\.png|pwa-maskable-512x512\.png|apple-touch-icon\.png)$/i;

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
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(SHELL_ASSETS.map((asset) => cache.add(asset)))
    ).then(() => self.skipWaiting())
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
  // Never intercept Vite dev/HMR, TS source modules, or live Express API endpoints
  if (
    url.pathname.startsWith("/@") ||
    url.pathname.startsWith("/node_modules/") ||
    url.pathname.startsWith("/src/") ||
    DYNAMIC_API_PAT.test(url.pathname)
  ) {
    return;
  }

  // App Shell: Stale-While-Revalidate (instant startup + background refresh)
  if (SHELL_PAT.test(url.pathname)) {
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
    return;
  }

  // Static Data JSON: Network-First so market feeds stay fresh, falling back to cache offline
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (isValidResponseType(url.pathname, res)) {
          const isJson = url.pathname.endsWith(".json");
          const cLen = Number(res.headers.get("content-length") || "0");
          const skipHeavy = isJson && (HEAVY_JSON_PAT.test(url.pathname) || cLen > 300000);
          if (!skipHeavy && isJson) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        return cached && isValidResponseType(url.pathname, cached) ? cached : new Response("Offline", { status: 503 });
      })
  );
});
