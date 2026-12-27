/*
 * The Freesound candidates on /dev/ambiance (lib/sound.ts), kept in the browser: each is downloaded once,
 * and from then on it plays from here, also after a reload and offline. The service worker (public/sw.js) looks
 * after our own files only; this works without it, so in development too.
 *
 * Freesound sends ~80 KB/s per file whatever the line can do, and a browser opens six connections to a site:
 * three download in the background, three stay free for what is being listened to.
 */

/** Not "algoheist-...": the service worker and development both clear caches of that name they don't know. */
const CACHE = "freesound-previews";
const AT_ONCE = 3;
/** how long a file may take to start, and then to go on (ms): the server sometimes takes a request and never answers */
const START = { now: 3000, background: 10000 }, STALLED = 15000;

/** null: no such storage here (plain http) */
const store = () => (typeof caches === "undefined" ? Promise.resolve(null) : caches.open(CACHE).catch(() => null));

const coming = new Map<string, Promise<Blob>>();

async function download(url: string, when: keyof typeof START, stop?: AbortSignal): Promise<Blob> {
  const quit = new AbortController(), abort = () => quit.abort();
  let timer = setTimeout(abort, START[when]);
  stop?.addEventListener("abort", abort);
  try {
    const res = await fetch(url, { signal: quit.signal, priority: when === "now" ? "auto" : "low" });
    if (!res.ok || !res.body) throw new Error(String(res.status));
    const reader = res.body.getReader(), parts: Uint8Array<ArrayBuffer>[] = [];
    for (;;) {
      clearTimeout(timer);
      timer = setTimeout(abort, STALLED);
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
    }
    return new Blob(parts, { type: "audio/mpeg" });
  } finally {
    clearTimeout(timer);
    stop?.removeEventListener("abort", abort);
  }
}

/** The file if it is here already; null if it isn't. */
export async function kept(url: string): Promise<Blob | null> {
  const res = await (await store())?.match(url).catch(() => undefined);
  return res ? res.blob() : null;
}

/** The file: from here, else from Freesound (and kept). Tries three times. */
export function recording(url: string, when: keyof typeof START = "now", stop?: AbortSignal): Promise<Blob> {
  let file = coming.get(url);
  if (!file) {
    const get = () => { stop?.throwIfAborted(); return download(url, when, stop); };
    file = (async () => {
      const here = await kept(url);
      if (here) return here;
      const blob = await get().catch(get).catch(get);
      await (await store())?.put(url, new Response(blob, { headers: { "Content-Type": blob.type } })).catch(() => {});   // full: it still plays
      return blob;
    })().finally(() => coming.delete(url));
    coming.set(url, file);
  }
  return file;
}

/**
 * Download all of these in the background. `order` is asked before each one, so what is wanted first can change.
 * `onCount`: how many are here. Files from an older list go. Not with Data Saver on. Returns how to stop it.
 */
export function keepAll(order: () => readonly string[], onCount: (n: number) => void): () => void {
  const quit = new AbortController(), stop = quit.signal;
  void (async () => {
    const cache = await store();
    if (!cache || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const wanted = new Set(order()), here = new Set<string>(), tried = new Set<string>();
    for (const { url } of await cache.keys()) {
      if (wanted.has(url)) { here.add(url); tried.add(url); } else await cache.delete(url);
    }
    if (stop.aborted) return;
    onCount(here.size);
    const line = async () => {
      for (;;) {
        const url = stop.aborted ? undefined : order().find(u => !tried.has(u));
        if (!url) return;
        tried.add(url);
        const ok = await recording(url, "background", stop).then(() => true, () => false);   // failed: the next visit tries again
        if (ok) here.add(url);
        if (ok && !stop.aborted) onCount(here.size);
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, line));
  })();
  return () => quit.abort();
}
