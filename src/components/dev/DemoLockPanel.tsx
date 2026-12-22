import type { LockView } from "@/lib/heist/director";
import type { DemoRoom } from "@/lib/heist/protocol";

/** Drawn over the camera picture, like the game's LockPanel: the brief, the lock, the counters. */
export default function DemoLockPanel({ room, view }: { room: DemoRoom; view: LockView | null }) {
  const spec = room.spec.locks[view?.lock ?? 0] ?? room.spec.locks[0];
  const n = view?.right.length || spec.length;
  const [cols, cell, font, gap] = n <= 8 ? [n, 64, 54, 12] : n <= 16 ? [8, 44, 36, 8] : [20, 27, 24, 4];
  const right = view ? view.right.filter(Boolean).length : 0;
  const hi = "font-normal text-ph-hi";
  const locks = room.spec.locks.length;

  return (
    <div className="relative z-[2] flex h-full flex-col gap-3">
      <p className="osd relative max-w-[85%] self-start bg-crt/85 px-[1ch] whitespace-pre-line text-ph-hi">{room.brief}</p>
      <div className="flex-1" />

      {view?.alarm && <p className="osd relative self-center bg-crt/85 px-[1ch] text-ph-hi motion-safe:animate-pulse">!! ALARM !!</p>}
      {view?.opened && !view.alarm && (view.lock === locks - 1 || locks === 1) && (
        <p className="osd inverse relative self-center px-[1ch] shadow-none">OPEN</p>
      )}

      <ol aria-label="Lock" className="grid self-center" style={{ gridTemplateColumns: `repeat(${Math.min(cols, n)}, ${cell}px)`, gap }}>
        {Array.from({ length: n }, (_, i) => {
          const ch = view?.guess[i] ?? "";
          const state = !ch ? "empty" : view?.right[i] ? "right" : "wrong";
          return (
            <li key={i} aria-label={`Place ${i + 1}: ${ch ? `${ch === " " ? "space" : ch}, ${state}` : "not tried"}`}>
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
            </li>
          );
        })}
      </ol>

      <p className="osd relative flex gap-[4ch] self-center bg-crt/85 px-[1.5ch] whitespace-pre">
        <span><b className={hi}>{right}</b> of {n} right</span>
        {locks > 1 && <span>floor <b className={hi}>{(view?.lock ?? 0) + 1}</b> of {locks}</span>}
        <span>tries: <b className={hi}>{view?.tries ?? 0}{spec.maxTries != null && ` / ${spec.maxTries}`}</b></span>
      </p>
    </div>
  );
}
