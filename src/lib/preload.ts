import { asset, assetsIn, PYODIDE_FILES } from "@/lib/assets";
import { avatarUrl, clipsUrl, previewUrl, ROSTER } from "@/lib/crew/roster";
import { castUrls } from "@/lib/prologue/cast";
import { PICKED_URLS } from "@/lib/sound";
import { loadPlayer } from "@/lib/storage";

/*
 * Getting the game in before it is needed. While a student reads the home screen and types the event
 * code and their name, everything the next pages need comes down in the background: the pages
 * themselves, the 3D code, the fonts painted into the office, the textures and models, then Python.
 * Files land in the browser's HTTP cache (cached for a year: next.config.ts) and, on HTTPS or
 * localhost, the service worker's (public/sw.js), so /crew and /play start from the cache.
 *
 * It is polite about it: one page load does it once, two files at a time at low priority, after the
 * page is idle, and not at all with Data Saver on.
 */

type Connection = { saveData?: boolean; effectiveType?: string };
export const connection = () => (navigator as { connection?: Connection }).connection;

const seen = new Set<string>();
let slots = 2;
const waiting: (() => void)[] = [];

/** Read a response to the end: a body nobody reads is never stored in the cache. */
async function drainBody(res: Response) {
  const reader = res.body?.getReader();
  if (reader) while (!(await reader.read()).done) { /* only stored, not used here */ }
}

async function pull(url: string) {
  if (slots === 0) await new Promise<void>(resolve => waiting.push(resolve));
  slots--;
  try {
    const res = await fetch(url, { priority: "low", credentials: "same-origin" } as RequestInit);
    if (res.ok) await drainBody(res);
    else seen.delete(url);                          // let a later call try again
  } catch {
    seen.delete(url);
  } finally {
    slots++;
    waiting.shift()?.();
  }
}

/** Download these into the cache (each at most once per page load). Resolves when all are in. */
export function warm(urls: string[]): Promise<void> {
  const fresh = urls.filter(u => !seen.has(u));
  for (const u of fresh) seen.add(u);
  return Promise.all(fresh.map(pull)).then(() => {});
}

/** The Python runtime (~5 MB compressed), for the CTF's Run key. */
export const preloadPython = () => (connection()?.saveData ? Promise.resolve() : warm(PYODIDE_FILES));

/** The 3D code, downloaded and parsed now; each module is kept, so the pages that need it start at once. */
function preloadCode() {
  return Promise.all([
    import("@/lib/office/standby"),                 // the office engine, the prologue and three.js
    import("@/lib/crew/stage"),
    import("@/components/play/StartDesk"),          // the PC's first page
    import("@/components/game/Game"),               // the CTF page and its code editor
  ]).catch(() => {});
}

/** The fonts painted into the office's textures (only the 3D office asks for them, see app/layout.tsx). */
function preloadFonts() {
  return import("@/lib/office/fonts").then(({ loadOfficeFonts, officeFonts }) => loadOfficeFonts(officeFonts())).catch(() => {});
}

let started = false;

/**
 * Everything the rest of the game needs, in the order it is needed. `prefetch` warms a page's route
 * (the Next.js router's). Runs once per page load; call it when the page is idle.
 */
export async function warmUpGame(prefetch: (href: string) => void) {
  if (started) return;
  started = true;
  const c = connection();
  if (c?.saveData || c?.effectiveType === "slow-2g" || c?.effectiveType === "2g") return;

  for (const href of ["/join", "/crew", "/play"]) prefetch(href);
  await preloadCode();
  await preloadFonts();
  const me = ROSTER.find(p => p.id === loadPlayer()?.character);   // who they played last
  await warm([
    ...assetsIn("/assets/textures/"),                       // the office's and the vault's surfaces
    previewUrl((me ?? ROSTER[0]).id),                       // who /crew opens on
    clipsUrl(true), clipsUrl(false),                        // both bodies' motion
    ...(me ? [avatarUrl(me.id)] : []),                      // a new student's avatar loads once they have picked it
    asset("/assets/models/algobot.glb"),                    // the robot, in the prologue and on the cameras
    ...castUrls(),                                          // the people in the prologue
  ]);
  await warm(ROSTER.map(p => previewUrl(p.id)));             // everyone on /crew (~6 MB), once what everybody needs is in
  await preloadPython();
  await warm(PICKED_URLS);                                   // the sounds (~5 MB): the game works without them
}
