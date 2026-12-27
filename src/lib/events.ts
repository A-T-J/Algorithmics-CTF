// Events and teams as the screens describe them. The server (lib/api.ts) holds them.
// Joining without a code is open practice: solo, with the default rooms, and nothing is sent anywhere.

import type { HeistEvent } from "./api";
import type { RoomSettings } from "./heist/settings";
import { loadHosted } from "./storage";

export interface EventInfo {
  /** the server's; missing for open practice */
  id?: string;
  code: string;
  /** true when students play in teams */
  teams: boolean;
  /** shown to the student, e.g. "solo" or "team (max 6)" */
  mode?: string;
  /** shown to the student, e.g. "open until Sat 20 Dec, 18:00" */
  until?: string;
  /** the host's room setup; missing = the default one */
  rooms?: RoomSettings[];
}

/** Most players in one team. Team events have any number of teams, each with up to this many players. */
export const TEAM_MAX = 6;

/** The host's two choices: 1 = solo, TEAM_MAX = teams of up to 6. */
export const TEAM_SIZES: readonly number[] = [1, TEAM_MAX];

export function modeLabel(teamSize: number): string {
  return teamSize === 1 ? "solo" : `team (max ${TEAM_MAX})`;
}

export const PRACTICE: EventInfo = { code: "", teams: false };

/** "Sat 20 Dec, 18:00", built from parts so the locale's own punctuation can't add stray commas. */
export function dayAndTime(iso: string): string {
  const format = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(format.formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute}`;
}

/** The server's event as the screens show it. `rooms` is only known where it was hosted. */
export function fromServer(e: HeistEvent, rooms?: RoomSettings[]): EventInfo {
  const until = e.endsAt ? `open until ${dayAndTime(e.endsAt)}` : undefined;
  return { id: e.id, code: e.code, teams: e.teamSize > 1, mode: modeLabel(e.teamSize), until, rooms };
}

/** What this browser knows about a code, for the game's rooms: only the event hosted here has its own. */
export function lookupEvent(code: string): EventInfo {
  const c = code.trim().toUpperCase();
  const hosted = loadHosted();
  if (hosted?.code === c) return hosted;
  return { code: c, teams: false };
}

export interface TeamInfo {
  name: string;
  /** who is already in the team, in joining order */
  players: string[];
}

/* The rules of a team, the same as the server's (supabase/migrations: 3___teams_table.sql, join_event). */

/** how long a team's name can be */
export const TEAM_NAME = { min: 2, max: 18 } as const;
/** A typed team name as it is kept. */
export const teamName = (typed: string) => typed.trim().replace(/\s+/g, " ");
/** Names ignore case, for teams and for players. */
export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The parked sign-in card (components/login) asks who is in a team. Nothing shows that card. */
export const teamMembers: (team: string) => string[] | null = () => null;

export function describeEvent(e: EventInfo): string {
  return [e.mode, e.until].filter(Boolean).join(" · ");
}
