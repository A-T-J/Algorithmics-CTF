import { useSyncExternalStore } from "react";

/*
 * What a whole team has in common: which locks are open, which room AlgoBot is in, and whether he is connected to the
 * lock there. Connected, he stays, and everybody tries that lock at the same time. Not connected, what he does with
 * his body is one thing after another, whoever asks for it. Everything else (whose
 * program runs, who tries which guess) belongs to one player. For now there is one player, and it is kept in their
 * browser; when teams play together, only this file has to learn about the others.
 */
export interface HeistState {
  /** rooms 1-4, by their place on the map (0-3) */
  opened: readonly boolean[];
  /** 0 the office, 1-4 */
  robot: number;
  /** he is connected to the lock of that room, until somebody disconnects him */
  connected: boolean;
}

export interface Heist {
  readonly state: HeistState;
  /** a program, or somebody at the keypad, opened this room's lock (0-3) */
  open(room: number): void;
  /** AlgoBot is in this room now */
  move(robot: number): void;
  /** He is connected to its lock, or not any more. `by`: the teammate whose program disconnected him; without it, it was this player's own. */
  connect(on: boolean, by?: string): void;
  /** a teammate disconnected him */
  onTaken(cb: (by: string) => void): () => void;
  subscribe(cb: (s: HeistState) => void): () => void;
}

/** `keep` saves every change. */
export function createHeist(from: Partial<HeistState>, keep?: (s: HeistState) => void): Heist {
  let state: HeistState = { opened: Array.from({ length: 4 }, (_, i) => !!from.opened?.[i]), robot: from.robot ?? 0, connected: !!from.robot && !!from.connected };
  const listeners = new Set<(s: HeistState) => void>(), taken = new Set<(by: string) => void>();
  const set = (s: HeistState) => {
    state = s;
    keep?.(s);
    for (const cb of listeners) cb(s);
  };
  return {
    get state() { return state; },
    open(room) { if (!state.opened[room]) set({ ...state, opened: state.opened.map((o, i) => o || i === room) }); },
    move(robot) { if (robot !== state.robot) set({ ...state, robot, connected: false }); },
    connect(on, by) {
      if (on === state.connected || !state.robot) return;
      set({ ...state, connected: on });
      if (!on && by !== undefined) for (const cb of taken) cb(by);
    },
    onTaken(cb) { taken.add(cb); return () => { taken.delete(cb); }; },
    subscribe(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
  };
}

export const useHeist = (h: Heist): HeistState => useSyncExternalStore(h.subscribe, () => h.state, () => h.state);
