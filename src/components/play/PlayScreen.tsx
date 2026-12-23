"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Game from "@/components/game/Game";
import { crewMember } from "@/lib/crew/roster";
import type { OfficeHandle, SeatState } from "@/lib/office/engine";
import { whenIdle } from "@/lib/slice";
import { loadPlayer } from "@/lib/storage";

/**
 * /play: the office in third person. Walk to your PC and press E: you sit down, the camera comes over
 * your shoulder into the monitor, and the CTF's page, laid on the glass, grows to fill the window.
 * F9 stands you back up. The page's layer is placed by the engine (see lib/office/sitting.ts).
 * three.js loads on demand after the page shows. Coming from /crew, the office is already built and
 * compiled there (lib/office/standby.ts) and simply moves onto this page.
 */
export default function PlayScreen() {
  const host = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const office = useRef<OfficeHandle | null>(null);
  const [near, setNear] = useState(false);
  const [seat, setSeat] = useState<SeatState>("walking");
  const [shown, setShown] = useState(false);
  // the CTF mounts, hidden, once the office is on screen (not while it loads, competing with it): its cameras
  // get ready while you walk to the PC, not as you sit down. It then stays mounted, keeping its progress.
  const [mounted, setMounted] = useState(false);
  const [ready, setReady] = useState(false);       // the office is on screen, fading in

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    const me = crewMember(loadPlayer()?.character);     // who you picked on /crew
    // the office /crew built in the background, or a new one; three.js loads on demand. One task later, so
    // React's development double effect (mount, unmount, mount) can't take the waiting office and throw it away.
    const t = setTimeout(() => void import("@/lib/office/standby").then(({ openOffice }) => openOffice(el, { id: me.id, female: me.female }, {
      overlay: page.current,
      onPrompt: setNear,
      onSeat: setSeat,
      onScreen: setShown,
      onReady: () => setReady(true),
    })).then(o => {
      if (cancelled) o.dispose();
      else office.current = o;
    }), 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
      office.current?.dispose();
      office.current = null;
    };
  }, []);

  // after the fade-in (so it can't stutter), when the page is idle
  useEffect(() => {
    if (!ready) return;
    let cancelIdle = () => {};
    const t = setTimeout(() => { cancelIdle = whenIdle(() => setMounted(true), 1000); }, FADE_MS);
    return () => { clearTimeout(t); cancelIdle(); };
  }, [ready]);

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
        {mounted && <Game active={shown} onLeave={() => office.current?.stand()} />}
      </div>
    </div>
  );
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
