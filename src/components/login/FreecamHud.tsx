"use client";

import { useEffect, useState, type CSSProperties, type RefObject } from "react";
import type { ExploreMode } from "@/lib/office/explore";

const HELP: Record<ExploreMode, string> = {
  walk: "WASD walk · mouse look · Shift run · wheel zoom · V fly",
  fly: "WASD fly · mouse look · E/Space up · Q/C down · Shift fast · wheel speed · V walk",
};

/** Controls and position over the office while walking or flying around it (for exploring the map). */
export default function FreecamHud({ mode, readout }: { mode: ExploreMode; readout: RefObject<HTMLSpanElement | null> }) {
  const [captured, setCaptured] = useState(false);

  useEffect(() => {
    const onLock = () => setCaptured(document.pointerLockElement !== null);
    document.addEventListener("pointerlockchange", onLock);
    return () => document.removeEventListener("pointerlockchange", onLock);
  }, []);

  return (
    <div style={BOX}>
      <div>{captured ? "Esc to release the mouse" : "Click the picture to take the mouse"}</div>
      <div style={DIM}>{HELP[mode]}</div>
      <span ref={readout} style={DIM} />
    </div>
  );
}

// a throwaway dev overlay, so plain inline styles
const BOX: CSSProperties = {
  position: "absolute", left: 12, top: 12, padding: "8px 12px", borderRadius: 4, pointerEvents: "none",
  background: "rgb(0 0 0 / 0.6)", color: "rgb(255 255 255 / 0.85)", font: "12px/20px ui-monospace, Consolas, monospace",
};
const DIM: CSSProperties = { color: "rgb(255 255 255 / 0.6)" };
