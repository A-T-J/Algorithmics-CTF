/*
 * ALGO HEIST's service worker: the game, kept on the laptop after the first visit.
 *
 * On top of the long-lived HTTP cache (next.config.ts) it adds a cache that is not evicted as easily,
 * starting without the network when the Wi-Fi drops, and V8's code cache for the scripts.
 * The pages fill it as they go (lib/preload.ts downloads ahead), so there is no precache list to keep.
 *
 *   /_next/static/...        file names carry a content hash: cache first, forever
 *   /assets/...?v=hash       models and textures with their content hash (lib/assets.ts): cache first
 *   /pyodide/<version>/...   the Python runtime, in a folder named after its version: cache first
 *   /favicon.ico, /icon.svg  with the content hash Next.js adds as their query: cache first
 *   page loads               network first (a new deploy shows at once), the cached copy when offline
 *   everything else          not touched (React Server Component data, the dev server, APIs)
 *
 * Changing VERSION drops every cache on the next visit. To retire the worker, deploy one whose
 * activate handler deletes its caches and calls self.registration.unregister().
 */
const VERSION = 1;
const PREFIX = "algoheist-";
const STATIC = `${PREFIX}static-v${VERSION}`;
const ASSETS = `${PREFIX}assets-v${VERSION}`;
const PAGES = `${PREFIX}pages-v${VERSION}`;
/** most entries a cache keeps; the oldest go first (old deploys' files, avatars not played lately) */
const LIMITS = { [STATIC]: 400, [ASSETS]: 150, [PAGES]: 40 };
/** the game's pages, kept from the first visit so it can start offline */
const START_PAGES = ["/", "/join", "/crew", "/play", "/host"];
/** a page load waits this long for the network before showing the copy it has */
const NETWORK_WAIT_MS = 4000;

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(PAGES)
      .then(cache => Promise.all(START_PAGES.map(p => cache.add(new Request(p, { cache: "reload" })).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keep = new Set([STATIC, ASSETS, PAGES]);
    for (const name of await caches.keys()) if (name.startsWith(PREFIX) && !keep.has(name)) await caches.delete(name);
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();                  // the page that registered it is served from now on
  })());
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;

  if (path.startsWith("/_next/static/")) event.respondWith(cacheFirst(event, STATIC));
  else if ((path.startsWith("/assets/") && url.searchParams.has("v")) || /^\/pyodide\/[^/]+\/[^/]+$/.test(path)
           || ((path === "/favicon.ico" || path === "/icon.svg") && url.search)) event.respondWith(cacheFirst(event, ASSETS));
  else if (req.mode === "navigate") event.respondWith(networkFirst(event));
});

// The page that registered the worker loaded its scripts before the worker was there: it sends their
// URLs (components/ServiceWorker.tsx), and they are kept too, so even the first visit can start offline.
self.addEventListener("message", event => {
  const { type, urls } = event.data || {};
  if (type !== "keep" || !Array.isArray(urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC);
    for (const u of urls) {
      const url = new URL(u, self.location.origin);
      if (url.origin !== self.location.origin || !url.pathname.startsWith("/_next/static/")) continue;
      if (!(await cache.match(url.href, { ignoreVary: true }))) await cache.add(url.href).catch(() => {});
    }
    await trim(STATIC);
  })());
});

/** From the cache; else from the network, keeping a copy. */
async function cacheFirst(event, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(event.request, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(event.request);
  if (res.ok && res.type === "basic") event.waitUntil(cache.put(event.request, res.clone()).then(() => trim(name)).catch(() => {}));
  return res;
}

/** From the network (keeping a copy); the cached copy if the network fails or is too slow. */
async function networkFirst(event) {
  const cache = await caches.open(PAGES);
  const url = new URL(event.request.url);
  url.search = "";                               // one copy per page, whatever its query
  const key = url.href;
  const network = (async () => {
    const res = (await event.preloadResponse) || (await fetch(event.request));
    if (res.ok && res.type === "basic") await cache.put(key, res.clone()).then(() => trim(PAGES)).catch(() => {});
    return res;
  })();
  event.waitUntil(network.catch(() => {}));
  const timeout = new Promise(resolve => setTimeout(resolve, NETWORK_WAIT_MS, null));
  const first = await Promise.race([network.catch(() => null), timeout]);
  if (first) return first;
  const cached = await cache.match(key, { ignoreVary: true }) || await cache.match("/", { ignoreVary: true });
  return cached || network;                      // nothing kept: wait for the network after all
}

async function trim(name) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - LIMITS[name]; i++) await cache.delete(keys[i]);
}
