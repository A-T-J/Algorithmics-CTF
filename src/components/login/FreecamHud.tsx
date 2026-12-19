"use client";

import { useEffect, useState, type CSSProperties, type RefObject } from "react";

/** Controls and camera position over the office while flying around it (for exploring the map). */
export default function FreecamHud({ readout }: { readout: RefObject<HTMLSpanElement | null> }) {
  const [flying, setFlying] = useState(false);

  useEffect(() => {
    const onLock = () => setFlying(document.pointerLockElement !== null);
    document.addEventListener("pointerlockchange", onLock);
    return () => document.removeEventListener("pointerlockchange", onLock);
  }, []);

  return (
    <div style={BOX}>
      <div>{flying ? "Esc to release the mouse" : "Click the picture to fly"}</div>
      <div style={DIM}>WASD fly · mouse look · E/Space up · Q/C down · Shift fast · wheel speed</div>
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
