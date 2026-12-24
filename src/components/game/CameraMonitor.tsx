"use client";

import { useEffect, useRef } from "react";
import type { MonitorHandle } from "@/lib/game/monitor";
import { TASKS } from "@/lib/game/tasks";

// each camera's name sits at the corner of its quarter, next to the centre of the screen
const CORNERS = [
  "right-[calc(50%+10px)] bottom-[calc(50%+8px)]", "left-[calc(50%+10px)] bottom-[calc(50%+8px)]",
  "right-[calc(50%+10px)] top-[calc(50%+8px)]", "left-[calc(50%+10px)] top-[calc(50%+8px)]",
];

/**
 * The security cameras: four rooms on one CRT, the live one labelled in inverse video.
 * three.js loads after the page shows, so the rest of the screen is usable right away.
 */
export default function CameraMonitor({ room, cracked, active = true, onReady }: {
  room: number;
  cracked: readonly boolean[];
  active?: boolean;
  /** the cameras are on, or failed to start */
  onReady?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const monitor = useRef<MonitorHandle | null>(null);
  const latest = useRef({ room, cracked, active, onReady });

  useEffect(() => {
    latest.current = { room, cracked, active, onReady };
    monitor.current?.show(room, cracked);
    monitor.current?.setActive(active);
  }, [room, cracked, active, onReady]);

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
      return m.built;
    }).catch(() => {}).then(() => { if (!cancelled) latest.current.onReady?.(); }), 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
      monitor.current?.dispose();
      monitor.current = null;
    };
  }, []);

  return (
    <>
      <div ref={host} aria-hidden="true" className="absolute inset-0 overflow-hidden bg-black" />
      <ol aria-label="Security cameras" className="pointer-events-none absolute inset-0 z-[1]">
        {TASKS.map((t, i) => (
          <li key={t.file} aria-current={i === room || undefined} className={`osd absolute px-[0.8ch] ${CORNERS[i]} ${i === room ? "inverse shadow-none" : "bg-crt/70 text-ph-dim"}`}>
            {i + 1} {t.room.toLowerCase()}
          </li>
        ))}
      </ol>
    </>
  );
}
