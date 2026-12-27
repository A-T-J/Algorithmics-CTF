"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { EventInfo } from "./events";

/* What the browser remembers between pages and visits. What a team shares is on the server (lib/api.ts). */

const PLAYER = "algoheist.player";
const HOSTED = "algoheist.hosted";
const CODE = "algoheist.code.";
const SCALE = "algoheist.scale";

/**
 * `event`: its code, and `eventId`: the server's (missing in open practice).
 * `character`: the crew member they play (see lib/crew/roster.ts); missing until they pick one.
 * `story`: they have seen the prologue ("office"), and sent AlgoBot to the rooms ("rooms"); missing: it is still to come.
 * `opened`: the rooms whose lock is open (0-3), `robot`: the one AlgoBot is in (1-4), and `connected`: to its lock; see lib/game/heist.ts.
 */
export interface Player {
  name: string; team: string | null; event: string; eventId?: string; character?: string;
  story?: "office" | "rooms"; opened?: number[]; robot?: number; connected?: boolean;
}

// "storage" only fires in other tabs, so writes here tell this tab's hooks themselves
const listeners = new Set<() => void>();

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  addEventListener("storage", cb);
  return () => { listeners.delete(cb); removeEventListener("storage", cb); };
};

function write(key: string, value: object | null) {
  if (value) localStorage.setItem(key, JSON.stringify(value));
  else localStorage.removeItem(key);
  listeners.forEach(cb => cb());
}

function parse<T>(raw: string | null): T | null {
  try { return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
}

function useStored<T>(key: string): T | null {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key), () => null);
  return useMemo(() => parse<T>(raw), [raw]);
}

export const savePlayer = (p: Player) => write(PLAYER, p);
export const clearPlayer = () => write(PLAYER, null);
/** The signed-in player, or null (also during server rendering). */
export const usePlayer = () => useStored<Player>(PLAYER);
/** The same, outside React. */
export const loadPlayer = () => (typeof localStorage === "undefined" ? null : parse<Player>(localStorage.getItem(PLAYER)));

export const saveHosted = (e: EventInfo) => write(HOSTED, e);
export const clearHosted = () => write(HOSTED, null);
/** The event this browser is hosting, or null (also during server rendering). */
export const useHosted = () => useStored<EventInfo>(HOSTED);
/** The same, outside React. */
export const loadHosted = () => (typeof localStorage === "undefined" ? null : parse<EventInfo>(localStorage.getItem(HOSTED)));

/** The resolution the office runs smoothly at on this laptop (0.6-1 of the screen's), found while playing (office/engine.ts). */
export const loadRenderScale = () => Math.min(1, Math.max(0.6, Number(localStorage.getItem(SCALE)) || 1));
export const saveRenderScale = (v: number) => localStorage.setItem(SCALE, v.toFixed(2));

/** every event has its own programs: a new one starts with the starters */
const codeKey = (file: string) => { const p = loadPlayer(); return CODE + (p?.eventId ? `${p.event}/` : "") + file; };
/** The student's code for a task file, so a refresh never loses work. */
export const loadCode = (file: string) => localStorage.getItem(codeKey(file));
export const saveCode = (file: string, text: string) => localStorage.setItem(codeKey(file), text);
/** the first program, on the PC in the office: it sends AlgoBot to the rooms (components/play/StartDesk.tsx) */
export const START_FILE = "start.py";
export const clearCode = (file: string) => localStorage.removeItem(codeKey(file));
