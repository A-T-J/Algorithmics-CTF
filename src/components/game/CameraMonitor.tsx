"use client";

import { useEffect, useRef } from "react";
import type { MonitorHandle } from "@/lib/game/monitor";

// each camera's name sits at the corner of its quarter, next to the centre of the screen
const CORNERS = [
  "right-[calc(50%+10px)] bottom-[calc(50%+8px)]", "left-[calc(50%+10px)] bottom-[calc(50%+8px)]",
  "right-[calc(50%+10px)] top-[calc(50%+8px)]", "left-[calc(50%+10px)] top-[calc(50%+8px)]",
];
// where what AlgoBot says goes in the live quarter: under the brief in the top ones, over the lock in the bottom ones
const CAPTION = ["left-[3%] top-[27%]", "left-[53%] top-[27%]", "left-[3%] top-[56%]", "left-[53%] top-[56%]"];

/**
 * The security cameras: four rooms on one CRT, the live one labelled in inverse video.
 * three.js loads after the page shows, so the rest of the screen is usable right away.
 * It hands its monitor to the page (`onMonitor`), which moves AlgoBot, and shows what he says and the
 * playback's speed (`osd`, from the director).
 */
export default function CameraMonitor({ names, room, cracked, active = true, osd, say, onMonitor, onReady }: {
  names: readonly string[];
  room: number;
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
  const latest = useRef({ room, cracked, active, onMonitor, onReady });

  useEffect(() => { latest.current = { room, cracked, active, onMonitor, onReady }; });

  useEffect(() => {
    monitor.current?.show(room, cracked);
    monitor.current?.setActive(active);
  }, [room, cracked, active]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    // the monitor built in the background on the way here (lib/game/standby.ts), or a new one; one task later, so
    // React's development double effect can't take the waiting monitor and throw it away
    const t = setTimeout(() => void import("@/lib/game/standby").then(({ openMonitor }) => openMonitor(el)).then(m => {
      if (cancelled) { m.dispose(); return; }
      monitor.current = m;
      m.show(latest.current.room, latest.current.cracked);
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
    <>
      <div ref={host} aria-hidden="true" className="absolute inset-0 overflow-hidden bg-black" />
      <ol aria-label="Security cameras" className="pointer-events-none absolute inset-0 z-[1]">
        {names.map((name, i) => (
          <li key={name} aria-current={i === room || undefined} className={`osd absolute px-[0.8ch] ${CORNERS[i]} ${i === room ? "inverse shadow-none" : "bg-crt/70 text-ph-dim"}`}>
            {i + 1} {name.toLowerCase()}
          </li>
        ))}
      </ol>
      {osd && <p aria-hidden="true" className="osd pointer-events-none absolute top-2 right-3 z-[3] bg-crt/80 px-[0.8ch] text-ph-hi">{osd === "PLAY" ? "▶ PLAY" : osd === "SKIP" ? "▶▶| SKIP" : `▶▶ ${osd}`}</p>}
      {say && (
        <p aria-live="polite" className={`osd pointer-events-none absolute z-[3] max-w-[44%] bg-crt/90 px-[1ch] text-ph-hi ${CAPTION[room]}`}>
          ALGOBOT&gt; {say}
        </p>
      )}
    </>
  );
}
