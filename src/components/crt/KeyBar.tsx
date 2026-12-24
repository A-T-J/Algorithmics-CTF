"use client";

import { useEffect, useRef, type ReactNode } from "react";

export interface KeyHint {
  /** a KeyboardEvent.key value, e.g. "Escape" or "F5" */
  key: string;
  label: ReactNode;
  /**
   * Runs on click and on the key. Leave it out for keys the page already handles natively
   * (Enter in a form, arrows in a menu): the hint is then shown but not bound twice.
   */
  onPress?: () => void;
}

const CAP: Record<string, string> = { Escape: "Esc" };
const press = "cursor-pointer whitespace-pre hover:text-ph-hi [&:hover_kbd]:bg-ph-hi focus-visible:outline-2 focus-visible:outline-ph";

/** The nano-style key bar at the bottom of every screen. Whatever it shows works; children go on the right.
 *  `active` false keeps the hints visible but binds nothing (a hidden embedded game). */
export default function KeyBar({ keys, active = true, children }: { keys: KeyHint[]; active?: boolean; children?: ReactNode }) {
  const latest = useRef({ keys, active });
  useEffect(() => { latest.current = { keys, active }; });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { keys, active } = latest.current;
      if (!active) return;
      const k = keys.find(k => k.key === e.key && k.onPress);
      if (!k || e.defaultPrevented || e.isComposing) return;
      e.preventDefault();                          // F5 runs code instead of reloading the page, even held down
      if (e.repeat) return;
      k.onPress!();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  return (
    <footer className="flex items-center justify-between whitespace-pre">
      <div className="flex gap-[2ch]">
        {keys.map(k => {
          const cap = <kbd className="inverse mr-[0.5ch] px-[0.5ch] font-[inherit] shadow-none">{CAP[k.key] ?? k.key}</kbd>;
          return k.onPress
            ? <button key={k.key} type="button" onClick={k.onPress} className={press}>{cap}{k.label}</button>
            : <span key={k.key}>{cap}{k.label}</span>;
        })}
      </div>
      {children}
    </footer>
  );
}
