"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Game from "@/components/game/Game";
import { crewMember } from "@/lib/crew/roster";
import type { OfficeHandle, SeatState } from "@/lib/office/engine";
import { loadPlayer } from "@/lib/storage";

/**
 * /play: the office in third person. Walk to your PC and press E: you sit down, the camera comes over
 * your shoulder into the monitor, and the CTF's page, laid on the glass, grows to fill the window.
 * F9 stands you back up. The page's layer is placed by the engine (see lib/office/sitting.ts).
 * three.js loads on demand after the page shows, same as the login screen.
 */
export default function PlayScreen() {
  const host = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const office = useRef<OfficeHandle | null>(null);
  const [near, setNear] = useState(false);
  const [seat, setSeat] = useState<SeatState>("walking");
  const [shown, setShown] = useState(false);
  // the CTF mounts, hidden, as soon as the office is up: its cameras compile their shaders while the office fades in,
  // not as you sit down. It then stays mounted, keeping its progress.
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    const css = getComputedStyle(document.documentElement);
    const family = (name: string) => css.getPropertyValue(name).trim() || "monospace";
    const fonts = { sans: family("--font-inter"), mono: family("--font-vt323"), marker: family("--font-marker"), hand: family("--font-hand") };
    // text is painted into textures, so these fonts must be in before the office is built
    const painted = Promise.all([`800 40px ${fonts.sans}`, `40px ${fonts.marker}`, `40px ${fonts.hand}`].map(f => document.fonts.load(f).catch(() => [])));
    const me = crewMember(loadPlayer()?.character);     // who you picked on /crew
    Promise.all([import("@/lib/office/engine"), painted]).then(([{ createOffice }]) => {
      if (cancelled) return;
      office.current = createOffice(el, {
        fonts,
        reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
        explore: true,
        interact: true,
        crew: { id: me.id, female: me.female },
        fly: process.env.NODE_ENV !== "production",
        overlay: page.current,
        onPrompt: setNear,
        onSeat: setSeat,
        onScreen: setShown,
      });
      setMounted(true);
    });
    return () => {
      cancelled = true;
      office.current?.dispose();
      office.current = null;
    };
  }, []);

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
