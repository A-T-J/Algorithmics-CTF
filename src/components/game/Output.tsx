import { useEffect, useRef } from "react";
import type { Kind, Line } from "./useRun";

const LOOK: Record<Kind, string> = { out: "", err: "text-ph-hi", say: "text-ph-dim", sys: "text-ph-dim", cmd: "" };

/** What the program printed, always scrolled to the newest line. `busy`: no prompt yet. */
export default function Output({ lines, busy }: { lines: readonly Line[]; busy: boolean }) {
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, busy]);

  return (
    <pre ref={box} aria-live="polite" className="absolute inset-x-[2ch] top-[18px] bottom-2.5 overflow-auto font-[inherit] whitespace-pre-wrap">
      {lines.map((l, i) => (
        <span key={i} className={LOOK[l.kind]}>
          {l.kind === "cmd" ? <><span className="text-ph-dim">$</span>{l.text.slice(1)}</> : l.text}
        </span>
      ))}
      {!busy && <span className="text-ph-dim">$ </span>}
    </pre>
  );
}
