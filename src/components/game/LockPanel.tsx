import type { LockState, Task } from "@/lib/game/tasks";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Drawn over the camera picture: the brief, the lock (which places are right), the limits. */
export default function LockPanel({ task, lock }: { task: Task; lock: LockState }) {
  const n = task.length;
  const [cols, cell, font, gap] = n <= 8 ? [n, 76, 64, 14] : n <= 16 ? [8, 46, 38, 8] : [20, 27, 24, 4];
  const right = lock.right.filter(Boolean).length;
  const hi = "font-normal text-ph-hi";

  return (
    <div className="relative z-[2] flex h-full flex-col gap-3">
      <p className="osd relative max-w-[85%] self-start bg-crt/85 px-[1ch] text-ph-hi">{task.brief}</p>
      <div className="flex-1" />

      <ol aria-label="Lock" className="grid self-center" style={{ gridTemplateColumns: `repeat(${cols}, ${cell}px)`, gap }}>
        {Array.from({ length: n }, (_, i) => {
          const ch = lock.guess[i] ?? "";
          const state = !ch ? "empty" : lock.right[i] ? "right" : "wrong";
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
        {task.locks && <span>floor <b className={hi}>{lock.lock}</b> of {task.locks}</span>}
        <span>tries: <b className={hi}>{lock.tries}{task.limit?.kind === "tries" && ` / ${task.limit.max}`}</b></span>
        {task.limit?.kind === "time" && <span>time: <b className={hi}>{clock(task.limit.seconds)}</b></span>}
      </p>
    </div>
  );
}
