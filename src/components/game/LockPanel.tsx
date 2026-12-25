import type { LockView } from "@/lib/heist/director";
import type { RunSpec } from "@/lib/heist/protocol";

/** Drawn over the camera picture: the brief, the lock (which places are right), the tries. */
export default function LockPanel({ brief, spec, view }: {
  brief: string;
  spec: RunSpec;
  /** the last guess on the lock; null before the first one */
  view: LockView | null;
}) {
  const floors = spec.locks.length, at = view?.lock ?? 0;
  const lock = spec.locks[at];
  const n = view?.right.length || lock.length;      // the vault's sentence sets its own length
  const [cols, cell, font, gap] = n <= 8 ? [n, 76, 64, 14] : n <= 16 ? [8, 46, 38, 8] : [20, 27, 24, 4];
  const right = view?.right.filter(Boolean).length ?? 0;
  const hi = "font-normal text-ph-hi";

  return (
    <div className="relative z-[2] flex h-full flex-col gap-3">
      <p className="osd relative max-w-[85%] self-start bg-crt/85 px-[1ch] whitespace-pre-line text-ph-hi">{brief}</p>
      <div className="flex-1" />

      {view?.alarm && <p className="osd relative self-center bg-crt/85 px-[1ch] text-ph-hi motion-safe:animate-pulse">!! ALARM !!</p>}
      {view?.opened && !view.alarm && at === floors - 1 && <p className="osd inverse relative self-center px-[1ch] shadow-none">OPEN</p>}

      <ol aria-label="Lock" className="grid self-center" style={{ gridTemplateColumns: `repeat(${cols}, ${cell}px)`, gap }}>
        {Array.from({ length: n }, (_, i) => {
          const ch = view?.guess[i] ?? "";
          const state = !ch ? "empty" : view?.right[i] ? "right" : "wrong";
          return (
            <li key={i} aria-label={`Place ${i + 1}: ${ch ? `${ch === " " ? "space" : ch}, ${state}` : "not tried"}`} className="grid justify-items-center gap-1">
              <span
                style={{ width: cell, height: cell * 1.1, fontSize: font }}
                className={[
                  "osd relative grid place-items-center border-2 leading-none",
                  state === "right" ? "inverse border-ph shadow-[0_0_14px_rgb(109_255_142/.28)]"
                    : state === "wrong" ? "border-ph-dim bg-crt/80 text-ph-dim" : "border-ph-faint bg-crt/80 text-ph-faint",
                ].join(" ")}
              >
                {ch === " " ? "·" : ch || "_"}
              </span>
              {n <= 8 && ch && <span className={`osd relative bg-crt/80 px-[0.5ch] ${state === "right" ? "text-ph" : "text-ph-dim"}`}>{state}</span>}
            </li>
          );
        })}
      </ol>

      <p className="osd relative flex gap-[5ch] self-center bg-crt/85 px-[1.5ch] whitespace-pre">
        <span><b className={hi}>{right}</b> of {n} right</span>
        {floors > 1 && <span>floor <b className={hi}>{at + 1}</b> of {floors}</span>}
        <span>tries: <b className={hi}>{view?.tries ?? 0}{lock.maxTries != null && ` / ${lock.maxTries}`}</b></span>
      </p>
    </div>
  );
}
