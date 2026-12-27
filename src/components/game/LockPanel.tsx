import type { ReactNode } from "react";
import type { LockView } from "@/lib/heist/director";
import type { RunSpec } from "@/lib/heist/protocol";

/** the room there is for the lock, in px, on a school laptop: under the camera names, or over them if it must */
const WIDTH = 660, HALF = 170, FULL = 310;
/** smaller than this, rows go over the camera names first */
const READABLE = 26;

/** How the characters are laid out: [in a line, cell width, gap]. One row may wrap; with more, each stays on its line.
 *  `height`: the most that many rows may take, in place of what there is under the camera. */
export function layout(rows: number, length: number, height?: number): [number, number, number] {
  if (rows === 1) return length <= 8 ? [length, 72, 14] : length <= 16 ? [8, 46, 8] : [20, 27, 4];
  const tall = (room: number, gap: number) => Math.floor((room / rows - gap) / 1.1);
  const most = (gap: number) => height != null ? tall(height, gap) : Math.max(tall(HALF, gap), Math.min(READABLE, tall(FULL, gap)));
  const fit = (gap: number) => Math.min(72, Math.floor((WIDTH + gap) / length) - gap, most(gap));
  const gap = [8, 4, 2].find(g => fit(g) >= g * 5) ?? 1;
  return [length, fit(gap), gap];
}

/** What is in a Python list, between its brackets. */
const List = ({ gap, children }: { gap: number; children: ReactNode }) => (
  <div className="flex" style={{ gap }}>
    <span aria-hidden="true" className="w-1.5 border-y-2 border-l-2 border-ph" />
    {children}
    <span aria-hidden="true" className="w-1.5 border-y-2 border-r-2 border-ph" />
  </div>
);

/** A lock somebody is typing on by hand (HandLockHud.tsx). All of it goes row after row. */
export interface Typing {
  /** one character or "" for each */
  text: readonly string[];
  cursor: number;
  /** not typed over since the last check, so right or wrong still counts */
  checked: readonly boolean[];
  /** the cursor's cell is off for a moment: that did nothing */
  miss?: boolean;
}

/** The lock as the list it is in Python: what is right is lit. */
export function LockList({ rows, length, view, typing, height }: {
  rows: number;
  length: number;
  /** the last guess on the lock; null before the first one */
  view: LockView | null;
  typing?: Typing;
  /** see layout() */
  height?: number;
}) {
  const [columns, cell, gap] = layout(rows, length, height);

  const row = (r: number) => (
    <List key={r} gap={gap}>
      <ol aria-label={rows > 1 ? `Row ${r + 1}` : "Lock"} className="grid" style={{ gridTemplateColumns: `repeat(${columns}, ${cell}px)`, gap }}>
        {Array.from({ length }, (_, i) => {
          const at = r * length + i, ch = (typing ? typing.text[at] : view?.guess[at]) ?? "";
          const state = !ch ? "empty" : typing && !typing.checked[at] ? "typed" : view?.right[at] ? "right" : "wrong";
          const judged = state === "right" || state === "wrong", here = typing?.cursor === at;
          return (
            <li key={i} aria-label={ch ? `${ch === " " ? "space" : ch}, ${state === "typed" ? "not checked" : state}` : "not tried"}
              className="grid justify-items-center gap-1" aria-current={here || undefined}>
              <span
                style={{ width: cell, height: cell * 1.1, fontSize: cell * 0.86 }}
                className={[
                  "osd relative grid place-items-center border-2 leading-none",
                  state === "right" ? "inverse border-ph shadow-[0_0_14px_rgb(109_255_142/.28)]"
                    : state === "wrong" ? "border-ph-dim bg-crt/80 text-ph-dim"
                    : state === "typed" ? "border-ph bg-crt/80 text-ph" : "border-ph-faint bg-crt/80 text-ph-faint",
                  ...(here ? [`outline-2 outline-ph-hi${typing.miss ? " opacity-20" : ""}`] : []),
                ].join(" ")}
              >
                {ch === " " ? "·" : ch || "_"}
                {here && <span aria-hidden="true" className={`absolute inset-x-[18%] bottom-[7%] h-[3px] motion-safe:animate-pulse ${state === "right" ? "bg-crt" : "bg-ph-hi"}`} />}
              </span>
              {/* by hand the word keeps its line even when there is none, so the lock does not jump */}
              {rows === 1 && length <= 8 && (typing || ch) && (
                <span className={`osd relative bg-crt/80 px-[0.5ch] ${state === "right" ? "text-ph" : "text-ph-dim"}${judged ? "" : " invisible"}`}>{state}</span>
              )}
            </li>
          );
        })}
      </ol>
    </List>
  );

  return rows === 1 ? row(0) : (
    <List gap={gap}><div className="flex flex-col" style={{ gap }}>{Array.from({ length: rows }, (_, r) => row(r))}</div></List>
  );
}

/** Under the lock: how much of it is right and how many tries went into it; children go after them. */
export function Tally({ spec, view, children }: { spec: RunSpec; view: LockView | null; children?: ReactNode }) {
  const { rows, length, maxTries } = spec.lock!;
  const right = view?.right.filter(Boolean).length ?? 0;
  const hi = "font-normal text-ph-hi";
  return (
    <p className="osd relative flex gap-[5ch] self-center bg-crt/85 px-[1.5ch] whitespace-pre">
      <span><b className={hi}>{right}</b> of {rows * length} right</span>
      <span>tries: <b className={hi}>{view?.tries ?? 0}{maxTries != null && ` / ${maxTries}`}</b></span>
      {children}
    </p>
  );
}

/** Drawn over the camera picture: the brief, the lock, the tries. */
export default function LockPanel({ brief, spec, view }: {
  brief: string;
  spec: RunSpec;
  /** the last guess on the lock; null before the first one */
  view: LockView | null;
}) {
  const { rows, length } = spec.lock!;
  return (
    <div className="relative z-[2] flex h-full flex-col gap-3">
      <p className="osd relative max-w-[85%] self-start bg-crt/85 px-[1ch] whitespace-pre-line text-ph-hi">{brief}</p>
      <div className="flex-1" />

      {view?.alarm && <p className="osd relative self-center bg-crt/85 px-[1ch] text-ph-hi motion-safe:animate-pulse">!! ALARM !!</p>}
      {view?.opened && !view.alarm && <p className="osd inverse relative self-center px-[1ch] shadow-none">OPEN</p>}

      <div className="self-center">
        <LockList rows={rows} length={length} view={view} />
      </div>

      <Tally spec={spec} view={view} />
    </div>
  );
}
