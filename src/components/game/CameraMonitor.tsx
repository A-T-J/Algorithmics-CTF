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
export default function CameraMonitor({ room, cracked, active = true }: { room: number; cracked: readonly boolean[]; active?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const monitor = useRef<MonitorHandle | null>(null);
  const latest = useRef({ room, cracked, active });

  useEffect(() => {
    latest.current = { room, cracked, active };
    monitor.current?.show(room, cracked);
    monitor.current?.setActive(active);
  }, [room, cracked, active]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    import("@/lib/game/monitor").then(({ createMonitor }) => {
      if (cancelled) return;
      monitor.current = createMonitor(el, { reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches });
      monitor.current.show(latest.current.room, latest.current.cracked);
      monitor.current.setActive(latest.current.active);
    });
    return () => {
      cancelled = true;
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
