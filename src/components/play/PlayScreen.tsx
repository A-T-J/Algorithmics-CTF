"use client";

import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { crewMember } from "@/lib/crew/roster";
import type { OfficeHandle, SeatState } from "@/lib/office/engine";
import { paintPage } from "@/lib/office/pagePicture";
import { whenIdle } from "@/lib/slice";
import { loadPlayer } from "@/lib/storage";

// the CTF and its code editor (~130 KB): downloaded ahead on the pages before this one (lib/preload.ts), and
// not in the way of the office when this page is opened directly
const Game = lazy(() => import("@/components/game/Game"));

/**
 * /play: the office in third person. Walk to your PC and press E: you sit down, the camera comes over
 * your shoulder into the monitor, and the CTF's page, laid on the glass, grows to fill the window.
 * F9 stands you back up. The page's layer is placed by the engine (see lib/office/sitting.ts); while you
 * walk around, the monitor shows a picture of the same page (lib/office/pagePicture.ts), as you left it.
 * three.js loads on demand after the page shows. Coming from home, join and crew, the office is already
 * built and compiled (lib/office/standby.ts, components/useStandby.ts) and simply moves onto this page.
 */
export default function PlayScreen() {
  const host = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const office = useRef<OfficeHandle | null>(null);
  const [near, setNear] = useState(false);
  const [seat, setSeat] = useState<SeatState>("walking");
  const [shown, setShown] = useState(false);
  // The CTF mounts hidden and stays mounted, keeping its progress. With its cameras already built on the way here,
  // at once: the office fades in with the page on your monitor. Otherwise once the office is on screen, so they
  // don't compete, and the monitor turns on a moment later.
  const [mounted, setMounted] = useState(false);
  const [cameras] = useState(gate);                  // opens when the CTF's page is all there
  const [ready, setReady] = useState(false);       // the office is on screen, fading in

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    const me = crewMember(loadPlayer()?.character);     // who you picked on /crew
    // the office built in the background on the way here, or a new one; three.js loads on demand. One task later, so
    // React's development double effect (mount, unmount, mount) can't take the waiting office and throw it away.
    const t = setTimeout(async () => {
      const [{ openOffice }, { monitorWaiting }] = await Promise.all([import("@/lib/office/standby"), import("@/lib/game/standby")]);
      if (cancelled) return;
      const early = monitorWaiting();
      if (early) setMounted(true);
      const o = await openOffice(el, { id: me.id, female: me.female }, {
        overlay: page.current,
        paintPage: (g, w, h) => { if (page.current?.firstElementChild) paintPage(page.current, g, w, h); },
        pageReady: early ? cameras.opened : undefined,
        onPrompt: setNear,
        onSeat: setSeat,
        onScreen: setShown,
        onReady: () => setReady(true),
      });
      if (cancelled) o.dispose();
      else office.current = o;
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
      office.current?.dispose();
      office.current = null;
    };
  }, [cameras]);

  // not mounted yet: after the fade-in (so it can't stutter), when the page is idle
  useEffect(() => {
    if (!ready || mounted) return;
    let cancelIdle = () => {};
    const t = setTimeout(() => { cancelIdle = whenIdle(() => setMounted(true), 1000); }, FADE_MS);
    return () => { clearTimeout(t); cancelIdle(); };
  }, [ready, mounted]);

  const onPage = useCallback(() => {
    cameras.open();
    office.current?.refreshScreen();                 // the office came first: the monitor turns on now
  }, [cameras]);

  // with the office on screen, Python downloads in the background (it is needed once you sit down)
  useEffect(() => {
    if (!mounted) return;
    return whenIdle(() => void import("@/lib/preload").then(p => p.preloadPython()), 4000);
  }, [mounted]);

  // seated: type straight away
  useEffect(() => {
    if (seat === "seated") page.current?.querySelector<HTMLElement>(".cm-content")?.focus();
  }, [seat]);

  const walking = seat === "walking";
  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <div ref={host} className="absolute inset-0" aria-hidden="true" />
      {walking && <div style={HINT}>Click to look around · WASD move · Shift run</div>}
      {walking && near && <div style={PROMPT}>[E] USE PC</div>}
      {/* the engine moves this onto the monitor's glass and back, and owns its inert from then on */}
      <div ref={page} style={PAGE} inert>
        {mounted && <Suspense fallback={null}><Game active={shown} onLeave={() => office.current?.stand()} onReady={onPage} /></Suspense>}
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

/** the office's fade from black (engine.ts) */
const FADE_MS = 1250;

// a throwaway overlay, so plain inline styles (like FreecamHud)
const HINT: CSSProperties = {
  position: "absolute", left: 12, top: 12, pointerEvents: "none",
  color: "rgb(255 255 255 / 0.6)", font: "12px/20px ui-monospace, Consolas, monospace",
};
const PROMPT: CSSProperties = {
  position: "absolute", left: "50%", bottom: 24, transform: "translateX(-50%)", pointerEvents: "none",
  color: "#6dff8e", font: "22px/1.2 var(--font-vt323), monospace", textShadow: "0 1px 3px rgb(0 0 0 / 0.9)",
};
const PAGE: CSSProperties = { position: "fixed", left: 0, top: 0, width: "100%", height: "100%", zIndex: 10, visibility: "hidden" };
