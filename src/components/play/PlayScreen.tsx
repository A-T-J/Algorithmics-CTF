"use client";

import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { crewMember } from "@/lib/crew/roster";
import type { SeatState } from "@/lib/office/engine";
import { paintPage } from "@/lib/office/pagePicture";
import type { Place } from "@/lib/office/standby";
import type { Part } from "@/lib/prologue/story";
import { whenIdle } from "@/lib/slice";
import { clearCode, loadPlayer, savePlayer, START_FILE } from "@/lib/storage";

// the CTF and its code editor (~130 KB): downloaded ahead on the pages before this one (lib/preload.ts), and
// not in the way of the office when this page is opened directly
const Game = lazy(() => import("@/components/game/Game"));
const StartDesk = lazy(() => import("./StartDesk"));

const DEV = process.env.NODE_ENV !== "production";

/**
 * /play: the prologue (lib/prologue), then the game, all in one office. The film plays by itself; its last shot
 * ends behind you and from there you walk: to your PC, where E sits you down, the camera comes over your
 * shoulder into the monitor, and the page laid on the glass grows to fill the window. F9 stands you back up.
 * On the PC is StartDesk until AlgoBot has left for the rooms, then the CTF. The page's layer is placed by the
 * engine (see lib/office/sitting.ts); while you walk around, the monitor shows a picture of the same page
 * (lib/office/pagePicture.ts), as you left it.
 * The film plays once after /crew: a reload goes on from where you were. Holding Tab skips it.
 * three.js loads on demand after the page shows. Coming from home, join and crew, the office is already
 * built and compiled, its people in it (lib/office/standby.ts, components/useStandby.ts), and simply moves onto this page.
 */
export default function PlayScreen() {
  const host = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLCanvasElement>(null);
  const place = useRef<Place | null>(null);
  const [{ part, film }, setStory] = useState<{ part: Part; film: boolean }>({ part: "happy", film: true });
  const [near, setNear] = useState(false);
  const [seat, setSeat] = useState<SeatState>("walking");
  const [shown, setShown] = useState(false);
  // What is on the PC. desk: the office's own camera and the first program. static: AlgoBot has left it, and the CTF
  // mounts, hidden. game: the CTF; it stays mounted, keeping its progress. null: the CTF is still to come.
  const [screen, setScreen] = useState<"desk" | "static" | "game" | null>(null);
  const [cameras] = useState(gate);                  // opens when the CTF's page is all there
  const [ready, setReady] = useState(false);       // the office is on screen, fading in
  const [slow, setSlow] = useState(false);         // it is taking a while
  const [visit, setVisit] = useState(0);           // Next keeps a page you leave, with its state: back here is a new visit
  const [holding, setHolding] = useState(false);   // Tab is down, to skip the film

  /** the office's canvas back where it was, before anyone sees the office again */
  const giveBack = useCallback(() => {
    if (!host.current || !place.current) return;
    place.current.story()?.watch(false);
    place.current.office.adopt(host.current);
  }, []);

  // Back here to play from the start: the last game goes before its own effects can take the cameras that wait for
  // this one. Only Next bringing the page back runs this with a game still in it.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useLayoutEffect(() => { if (loadPlayer()?.story !== "rooms") setScreen(null); }, []);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    const player = loadPlayer(), me = crewMember(player?.character);     // who you picked on /crew
    const hash = DEV ? location.hash.slice(1).split("-") : [];           // development: #fired starts there, #fired-team with a team
    const from = (hash[0] as Part) || player?.story || "happy", team = hash[1] === "team" || !!player?.team;
    let now: Part = from;

    function onState(s: { part: Part; film: boolean }) {
      now = s.part;
      setStory(s);
      if (s.film || (now !== "office" && now !== "rooms")) return;
      const p = loadPlayer();
      if (p && p.story !== now) savePlayer({ ...p, story: now });
      // he has left the office (told in the middle of a frame: let it finish)
      if (now === "rooms") setTimeout(() => { giveBack(); setScreen(s => (s === "desk" ? "static" : s)); }, 0);
    }

    // the office built in the background on the way here, or a new one; three.js loads on demand. One task later, so
    // React's development double effect (mount, unmount, mount) can't take the waiting office and throw it away.
    const t = setTimeout(async () => {
      const [{ openOffice }, { monitorWaiting, prepareMonitor }] = await Promise.all([import("@/lib/office/standby"), import("@/lib/game/standby")]);
      if (cancelled) return;
      // the CTF's cameras, if they are built already: keep them, the film is longer than they would wait
      const early = monitorWaiting();
      if (early) prepareMonitor().catch(() => {});
      if (page.current) page.current.style.visibility = "hidden";       // left while seated, it still covers the window
      setVisit(v => v + 1);
      setStory({ part: from, film: true });
      setSeat("walking");
      setNear(false);
      setShown(false);
      setReady(false);
      setSlow(false);
      // With them, the CTF mounts at once: the office fades in with the page on your monitor. Otherwise once the office
      // is on screen, so they don't compete, and the monitor turns on a moment later.
      setScreen(from !== "rooms" ? "desk" : early ? "game" : null);
      if (from !== "rooms" && from !== "office") clearCode(START_FILE);
      const o = await openOffice(el, { id: me.id, female: me.female }, {
        overlay: page.current,
        paintPage: (g, w, h) => {
          if (now === "happy" || now === "adam" || now === "fired") { paintWork(g, w, h); return; }
          if (now !== "rooms" && still.current) place.current?.story()?.still(still.current);
          if (page.current?.firstElementChild) paintPage(page.current, g, w, h);
        },
        pageReady: early && from === "rooms" ? cameras.opened : undefined,
        onPrompt: setNear,
        onSeat: setSeat,
        onScreen: setShown,
        onRise: giveBack,
        onReady: () => setReady(true),
      }, { from, team, onState, onFeed: () => { if (feed.current) feed.current.style.opacity = "1"; } });
      if (cancelled) o.dispose();
      else place.current = o;
    }, 0);
    const late = setTimeout(() => setSlow(true), 1500);
    return () => {
      cancelled = true;
      clearTimeout(t);
      clearTimeout(late);
      place.current?.dispose();
      place.current = null;
      void import("@/lib/game/standby").then(m => m.releaseMonitor());     // cameras nobody got to
    };
  }, [cameras, giveBack]);

  // the CTF not mounted yet: after the fade-in (so it can't stutter), when the page is idle
  useEffect(() => {
    if (!ready || screen) return;
    let cancelIdle = () => {};
    const t = setTimeout(() => { cancelIdle = whenIdle(() => setScreen("game"), 1000); }, FADE_MS);
    return () => { clearTimeout(t); cancelIdle(); };
  }, [ready, screen]);

  // your monitor: your own work until everyone is gone, then the page as it is now. Once more when the film is over:
  // skipped, its part changes while the room is still full.
  const paint = useCallback(() => place.current?.office.refreshScreen(), []);
  useEffect(() => { if (ready) paint(); }, [ready, part, film, screen, paint]);
  const onGame = useCallback(() => {
    cameras.open();
    setScreen("game");
    paint();                                         // the office came first: the monitor turns on now
  }, [cameras, paint]);

  // with the office on screen, Python downloads in the background (it is needed once you sit down)
  useEffect(() => {
    if (!ready) return;
    return whenIdle(() => void import("@/lib/preload").then(p => p.preloadPython()), 4000);
  }, [ready]);

  // Seated: type straight away. At the first page, the office's own canvas moves into it, as the picture of the
  // office's security camera, and the CTF's cameras are built while you type.
  useEffect(() => {
    if (seat !== "seated") return;
    if (screen !== "desk" || !feed.current || !place.current) { page.current?.querySelector<HTMLElement>(".cm-content")?.focus(); return; }
    feed.current.style.opacity = "0";                // until its first picture; the still is under it
    place.current.story()?.watch(true);
    place.current.office.adopt(feed.current);
    void import("@/lib/game/standby").then(m => m.prepareMonitor()).catch(() => {});
  }, [seat, screen]);

  // Tab, held down, skips the film. Let go too early, or gone to another window, and it plays on.
  useEffect(() => {
    if (seat !== "walking") return;                  // in the editor, Tab indents
    let t: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => { clearTimeout(t); t = undefined; setHolding(false); };
    const onDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.ctrlKey || e.metaKey || e.altKey) return;
      // still down after the film, it would move the focus out of the page, and WASD with it
      if (film || e.repeat) e.preventDefault();
      if (!film || !ready || t) return;
      setHolding(true);
      t = setTimeout(() => place.current?.story()?.skip(true), HOLD_MS);
    };
    const onUp = (e: KeyboardEvent) => { if (e.key === "Tab") cancel(); };
    addEventListener("keydown", onDown);
    addEventListener("keyup", onUp);
    addEventListener("blur", cancel);
    return () => {
      cancel();
      removeEventListener("keydown", onDown);
      removeEventListener("keyup", onUp);
      removeEventListener("blur", cancel);
    };
  }, [film, ready, seat]);

  // development: Enter goes on to the next chapter
  useEffect(() => {
    if (!DEV || !film) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Enter" && !e.repeat) place.current?.story()?.skip(); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [film]);

  const walking = seat === "walking" && !film, leave = () => place.current?.office.stand();
  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <div ref={host} className="absolute inset-0" aria-hidden="true" />
      {slow && !ready && <p style={LOADING}>loading the office ...</p>}
      {[{ top: 0 }, { bottom: 0 }].map((side, i) => <div key={i} aria-hidden="true" style={{ ...BAR, ...side, height: ready && film ? "9vh" : 0 }} />)}
      {/* in the lower black bar; it lights up from the left while you hold */}
      {ready && film && (
        <p style={SKIP}>
          {SKIP_TEXT}
          <span aria-hidden="true" style={{ ...LIT, clipPath: `inset(0 ${holding ? 0 : 100}% 0 0)`, transition: `clip-path ${holding ? HOLD_MS : 150}ms linear` }}>{SKIP_TEXT}</span>
        </p>
      )}
      {walking && <div style={HINT}>Click to look around · WASD move · Shift run</div>}
      {/* what to do; at the PC, the key that does it */}
      {walking && <p style={PROMPT}>{near ? "[E] USE PC" : "Get AlgoBot into ADAM's vault from your PC."}</p>}
      {/* the engine moves this onto the monitor's glass and back, and owns its inert from then on */}
      <div ref={page} style={PAGE} inert>
        {(screen === "desk" || screen === "static") && (
          <Suspense fallback={null}>
            <StartDesk
              key={visit} active={shown && seat === "seated"} signal={screen === "desk"} feed={feed} still={still}
              perform={c => place.current?.story()?.send(c) ?? Promise.resolve()} onType={() => place.current?.story()?.typed()}
              onLeave={leave} onReady={paint}
            />
          </Suspense>
        )}
        {(screen === "static" || screen === "game") && (
          <div style={{ position: "absolute", inset: 0, visibility: screen === "game" ? undefined : "hidden" }}>
            <Suspense fallback={null}><Game active={shown && screen === "game"} onLeave={leave} onReady={onGame} /></Suspense>
          </div>
        )}
      </div>
    </div>
  );
}

/** Something to wait for, and what ends the wait. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>(resolve => { open = resolve; });
  return { opened, open: () => open() };
}

const WORK = ["# invoice_report.py", "", "def total(invoices):", "    s = 0", "    for inv in invoices:", "        s += inv.amount", "    return s", "", "print(total(load(\"march.csv\")))"];
/** what you were working on, before all this */
function paintWork(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = "#061008"; g.fillRect(0, 0, w, h);
  g.font = `${h * 0.066}px ${getComputedStyle(document.documentElement).getPropertyValue("--font-vt323")}`; g.textBaseline = "top";
  WORK.forEach((l, i) => { g.fillStyle = l.startsWith("#") ? "#2e8a47" : "#6dff8e"; g.fillText(l, w * 0.05, h * (0.08 + i * 0.08)); });
}

/** the office's fade from black (engine.ts) */
const FADE_MS = 1250;
/** how long Tab is held to skip the film */
const HOLD_MS = 1000;
const SKIP_TEXT = "HOLD [TAB] TO SKIP";

// a throwaway overlay, so plain inline styles (like FreecamHud)
const HINT: CSSProperties = {
  position: "absolute", left: 24, bottom: 24, maxWidth: "calc(50% - 224px)", pointerEvents: "none",     // in a narrow window it wraps, clear of PROMPT
  color: "rgb(255 255 255 / 0.6)", font: "12px/20px ui-monospace, Consolas, monospace",
};
const GREEN: CSSProperties = {
  position: "absolute", pointerEvents: "none", margin: 0,
  color: "#6dff8e", font: "22px/1.2 var(--font-vt323), monospace", textShadow: "0 1px 3px rgb(0 0 0 / 0.9)",
};
const PROMPT: CSSProperties = { ...GREEN, left: "50%", bottom: 24, transform: "translateX(-50%)", whiteSpace: "nowrap" };
const LOADING: CSSProperties = { ...GREEN, inset: 0, display: "grid", placeItems: "center", color: "#2e8a47" };
const SKIP: CSSProperties = { ...GREEN, right: 24, bottom: "4.5vh", transform: "translateY(50%)", whiteSpace: "nowrap", color: "#2e8a47" };
const LIT: CSSProperties = { position: "absolute", inset: 0, color: "#d4ffdd" };
/** the film's black bars */
const BAR: CSSProperties = { position: "absolute", left: 0, right: 0, background: "#000", transition: "height .5s ease", pointerEvents: "none" };
const PAGE: CSSProperties = { position: "fixed", left: 0, top: 0, width: "100%", height: "100%", zIndex: 10, visibility: "hidden" };
