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
 *   /host                    not touched: behind a password, so no copy of it stays on a laptop
 *   everything else          not touched (React Server Component data, the dev server, APIs)
 *
 * Changing VERSION drops every cache on the next visit. To retire the worker, deploy one whose
 * activate handler deletes its caches and calls self.registration.unregister().
 */
const VERSION = 2;
const PREFIX = "algoheist-";
const STATIC = `${PREFIX}static-v${VERSION}`;
const ASSETS = `${PREFIX}assets-v${VERSION}`;
const PAGES = `${PREFIX}pages-v${VERSION}`;
/** most entries a cache keeps; the oldest go first, except what was used since the worker started */
const LIMITS = { [STATIC]: 400, [ASSETS]: 200, [PAGES]: 40 };
/** what this worker has served: in use, whatever its age (a file that never changes is the oldest entry there is) */
const used = new Set();
/** the game's pages, kept from the first visit so it can start offline */
const START_PAGES = ["/", "/join", "/crew", "/play"];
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
  else if (req.mode === "navigate" && path !== "/host") event.respondWith(networkFirst(event));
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
    await follow(cache, urls.map(u => new URL(u, self.location.origin).pathname));
    await trim(STATIC);
  })());
});

/** what follow() has already read */
const followed = new Set();

/**
 * Keep every script the game's pages may still ask for, not only those this visit used. The bundler cuts
 * the same code up differently for each page it is loaded from, so /play opened from /crew and /play
 * reloaded need different files; without the second set, a reload with no Wi-Fi is a black screen.
 * Starts from the pages kept and `paths`, and reads its way through the files they name.
 */
async function follow(cache, paths) {
  const named = text => [...text.matchAll(/static\/chunks\/[\w.~-]+\.(?:js|css)/g)].map(m => `/_next/${m[0]}`);
  const pages = await caches.open(PAGES), todo = [...paths];
  for (const req of await pages.keys()) todo.push(...named(await (await pages.match(req, { ignoreVary: true })).text()));
  while (todo.length) {
    const path = todo.pop();
    if (followed.has(path) || !path.startsWith("/_next/static/chunks/")) continue;
    followed.add(path);
    const url = new URL(path, self.location.origin).href;
    let res = await cache.match(url, { ignoreVary: true });
    if (!res) {
      res = await fetch(url, { priority: "low" }).catch(() => null);
      if (!res || !res.ok) { if (!res) followed.delete(path); continue; }     // offline: another time
      await cache.put(url, res.clone());
    }
    used.add(url);
    todo.push(...named(await res.text()));
  }
}

/** From the cache; else from the network, keeping a copy. */
async function cacheFirst(event, name) {
  const cache = await caches.open(name);
  used.add(event.request.url);
  const hit = await cache.match(event.request, { ignoreVary: true });
  // A worker's script reads its settings from the #hash of its own URL, and a stored response brings the URL it was
  // stored under, without one. A response made here has none, so the browser keeps the URL that was asked for.
  const answer = r => (event.request.destination === "worker" ? new Response(r.body, { status: r.status, statusText: r.statusText, headers: r.headers }) : r);
  if (hit) return answer(hit);
  const res = await fetch(event.request);
  if (res.ok && res.type === "basic") {
    event.waitUntil(cache.put(event.request, res.clone())
      .then(() => (name === ASSETS ? dropOlder(cache, event.request.url) : undefined))
      .then(() => trim(name)).catch(() => {}));
  }
  return answer(res);
}

/** A new version of an asset replaces the old one: the same file with another ?v=hash, or Python from another version's folder. */
async function dropOlder(cache, url) {
  const file = u => new URL(u).pathname.replace(/^\/pyodide\/[^/]+\//, "/pyodide/");
  for (const req of await cache.keys()) if (req.url !== url && file(req.url) === file(url)) await cache.delete(req);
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
  let extra = keys.length - LIMITS[name];
  for (const pass of [k => !used.has(k.url), () => true]) {   // what is in use goes last
    for (const k of keys) {
      if (extra <= 0) return;
      if (pass(k) && await cache.delete(k)) extra--;
    }
  }
}
