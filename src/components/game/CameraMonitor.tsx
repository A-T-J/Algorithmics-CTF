"use client";

import { useEffect, useRef } from "react";
import type { MonitorHandle } from "@/lib/game/monitor";
import CameraView from "./CameraView";

/**
 * The security cameras on a page that has no office around it (/host): they bring their own four rooms.
 * three.js loads after the page shows, so the rest of the screen is usable right away.
 * It hands its monitor to the page (`onMonitor`), which moves AlgoBot, and shows what he says and the
 * playback's speed (`osd`, from the director).
 */
export default function CameraMonitor({ names, room, solo = null, cracked, active = true, osd, say, onMonitor, onReady }: {
  names: readonly string[];
  room: number;
  /** only this camera, filling the screen; null: all four */
  solo?: number | null;
  cracked: readonly boolean[];
  active?: boolean;
  osd: string;
  say: string;
  /** the monitor once it is on; null when it goes */
  onMonitor: (m: MonitorHandle | null) => void;
  /** the cameras are on, or failed to start */
  onReady?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const monitor = useRef<MonitorHandle | null>(null);
  const latest = useRef({ room, solo, cracked, active, onMonitor, onReady });

  useEffect(() => { latest.current = { room, solo, cracked, active, onMonitor, onReady }; });

  useEffect(() => {
    monitor.current?.show(room, cracked);
    monitor.current?.pick(solo);
    monitor.current?.setActive(active);
  }, [room, solo, cracked, active]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    // one task later, so React's development double effect doesn't build it twice
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => void import("@/lib/game/monitor").then(({ createMonitor }) => createMonitor(el, { reducedMotion })).then(m => {
      if (cancelled) { m.dispose(); return; }
      monitor.current = m;
      m.show(latest.current.room, latest.current.cracked);
      m.pick(latest.current.solo);
      m.setActive(latest.current.active);
      return m.built.then(() => { if (!cancelled) latest.current.onMonitor(m); });
    }).catch(() => {}).then(() => { if (!cancelled) latest.current.onReady?.(); }), 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
      latest.current.onMonitor(null);
      monitor.current?.dispose();
      monitor.current = null;
    };
  }, []);

  return (
    <CameraView names={names} room={room} solo={solo} osd={osd} say={say}>
      <div ref={host} aria-hidden="true" className="absolute inset-0 overflow-hidden bg-black" />
    </CameraView>
  );
}
