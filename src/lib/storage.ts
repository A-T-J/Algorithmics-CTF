"use client";

import { useMemo, useSyncExternalStore } from "react";

/* What the browser remembers between pages and visits. There is no backend yet. */

const PLAYER = "algoheist.player";
const CODE = "algoheist.code.";

export interface Player { name: string; team: string | null; event: string }

export function savePlayer(p: Player) {
  localStorage.setItem(PLAYER, JSON.stringify(p));
}

const subscribe = (cb: () => void) => {
  addEventListener("storage", cb);
  return () => removeEventListener("storage", cb);
};

/** The signed-in player, or null (also during server rendering). */
export function usePlayer(): Player | null {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(PLAYER), () => null);
  return useMemo(() => {
    try { return raw ? (JSON.parse(raw) as Player) : null; } catch { return null; }
  }, [raw]);
}

/** The student's code for a task file, so a refresh never loses work. */
export const loadCode = (file: string) => localStorage.getItem(CODE + file);
export const saveCode = (file: string, text: string) => localStorage.setItem(CODE + file, text);
export const clearCode = (file: string) => localStorage.removeItem(CODE + file);
