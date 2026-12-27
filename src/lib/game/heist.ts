import { useSyncExternalStore } from "react";

/*
 * What a whole team has in common: which locks are open, which room AlgoBot is in, and whether he is connected to the
 * lock there. Connected, he stays, and everybody tries that lock at the same time. Not connected, what he does with
 * his body is one thing after another, whoever asks for it. Everything else (whose
 * program runs, who tries which guess) belongs to one player. In an event the server keeps it (lib/team/session.ts):
 * `tell` is how it hears what happened here, `sync` is what happened elsewhere. In open practice it stays in the browser.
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
  /** The alarm goes off: every lock shuts, and AlgoBot is back in the first room, not connected. `by`: the teammate who did it; without it, it was this player. */
  alarm(by?: string): void;
  /** What the server says, a teammate's doing: `by` is their name. A lock that is open stays open, until the alarm. */
  sync(next: Partial<HeistState>, by?: string): void;
  /** a teammate disconnected him */
  onTaken(cb: (by: string) => void): () => void;
  /** The alarm went off and changed something. `stays`: AlgoBot is at the first room's lock, connected, and goes on. */
  onAlarm(cb: (by: string | undefined, stays: boolean) => void): () => void;
  /** where the alarm sends everyone: the first room they play (1-4) */
  readonly first: number;
  subscribe(cb: (s: HeistState) => void): () => void;
}

/** `rooms`: the ones they play (0-3); the others have no lock to shut. `keep` saves every change. `tell` gets AlgoBot's own: this player's program moved him, connected or disconnected him. */
export function createHeist(from: Partial<HeistState>, rooms: readonly number[], keep?: (s: HeistState) => void, tell?: (s: HeistState) => void): Heist {
  let state: HeistState = { opened: Array.from({ length: 4 }, (_, i) => !!from.opened?.[i]), robot: from.robot ?? 0, connected: !!from.robot && !!from.connected };
  const listeners = new Set<(s: HeistState) => void>(), taken = new Set<(by: string) => void>(), alarmed = new Set<(by: string | undefined, stays: boolean) => void>();
  const first = Math.min(...rooms) + 1;
  const set = (s: HeistState) => {
    state = s;
    keep?.(s);
    for (const cb of listeners) cb(s);
  };
  return {
    get state() { return state; },
    first,
    open(room) { if (!state.opened[room]) set({ ...state, opened: state.opened.map((o, i) => o || i === room) }); },
    move(robot) {
      if (robot === state.robot) return;
      set({ ...state, robot, connected: false });
      tell?.(state);
    },
    connect(on, by) {
      if (on === state.connected || !state.robot) return;
      set({ ...state, connected: on });
      if (by === undefined) tell?.(state);
      else if (!on) for (const cb of taken) cb(by);
    },
    alarm(by) {
      const { opened, robot, connected } = state, away = robot > 0 && robot !== first, stays = connected && !away;
      if (!away && !opened.some((o, i) => o && rooms.includes(i))) return;
      set({ opened: opened.map((o, i) => o && !rooms.includes(i)), robot: away ? first : robot, connected: stays });
      for (const cb of alarmed) cb(by, stays);
    },
    sync(next, by) {
      const was = state, opened = was.opened.map((o, i) => o || !!next.opened?.[i]), robot = next.robot ?? was.robot;
      const connected = robot > 0 && (next.connected ?? was.connected);
      if (robot === was.robot && connected === was.connected && opened.every((o, i) => o === was.opened[i])) return;
      set({ opened, robot, connected });
      if (was.connected && (!connected || robot !== was.robot)) for (const cb of taken) cb(by ?? "Somebody");
    },
    onTaken(cb) { taken.add(cb); return () => { taken.delete(cb); }; },
    onAlarm(cb) { alarmed.add(cb); return () => { alarmed.delete(cb); }; },
    subscribe(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
  };
}

export const useHeist = (h: Heist): HeistState => useSyncExternalStore(h.subscribe, () => h.state, () => h.state);
