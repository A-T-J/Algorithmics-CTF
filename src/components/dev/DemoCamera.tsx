"use client";

import { useEffect, useRef } from "react";
import type { MonitorHandle } from "@/lib/game/monitor";

// each camera's name sits at the corner of its quarter, next to the centre of the screen
const CORNERS = [
  "right-[calc(50%+10px)] bottom-[calc(50%+8px)]", "left-[calc(50%+10px)] bottom-[calc(50%+8px)]",
  "right-[calc(50%+10px)] top-[calc(50%+8px)]", "left-[calc(50%+10px)] top-[calc(50%+8px)]",
];
// where the live quarter's caption goes (the robot stands near the middle of each picture)
// (below the brief in the top quarters, above the lock cells in the bottom ones)
const CAPTION = ["left-[3%] top-[27%]", "left-[53%] top-[27%]", "left-[3%] top-[56%]", "left-[53%] top-[56%]"];

/**
 * The same four-camera CRT as the game, but it hands its monitor to the page, so the demo can
 * drive AlgoBot. It also draws the VCR label and what AlgoBot says.
 */
export default function DemoCamera({ room, cracked, names, osd, say, onMonitor }: {
  room: number;
  cracked: readonly boolean[];
  names: readonly string[];
  osd: string;
  say: string;
  onMonitor: (m: MonitorHandle | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const monitor = useRef<MonitorHandle | null>(null);
  const latest = useRef({ room, cracked, onMonitor });
  useEffect(() => { latest.current = { room, cracked, onMonitor }; });

  useEffect(() => { monitor.current?.show(room, cracked); }, [room, cracked]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    import("@/lib/game/monitor").then(({ createMonitor }) => {
      if (cancelled) return;
      const m = createMonitor(el, { reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches });
      monitor.current = m;
      m.show(latest.current.room, latest.current.cracked);
      latest.current.onMonitor(m);
    });
    return () => {
      cancelled = true;
      latest.current.onMonitor(null);
      monitor.current?.dispose();
      monitor.current = null;
    };
  }, []);

  return (
    <>
      <div ref={host} aria-hidden="true" className="absolute inset-0 overflow-hidden bg-black" />
      <ol aria-label="Security cameras" className="pointer-events-none absolute inset-0 z-[1]">
        {names.map((n, i) => (
          <li key={n} aria-current={i === room || undefined} className={`osd absolute px-[0.8ch] ${CORNERS[i]} ${i === room ? "inverse shadow-none" : "bg-crt/70 text-ph-dim"}`}>
            {i + 1} {n.toLowerCase()}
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
