// Events and teams. There is no backend yet, so every event code is accepted.
// Only the event hosted in this browser has details; any other code is a solo event with the default rooms.

import type { RoomSettings } from "./heist/settings";
import { loadHosted } from "./storage";

export interface EventInfo {
  code: string;
  /** true when students play in teams */
  teams: boolean;
  /** shown to the student, e.g. "solo" or "teams of 3" */
  mode?: string;
  /** shown to the student, e.g. "open until Sat 20 Dec, 18:00" */
  until?: string;
  /** the host's room setup, the event's own copy; missing = the default one */
  rooms?: RoomSettings[];
}

export const TEAM_SIZES: readonly number[] = [1, 2, 3, 4]; // 1 = solo

export interface EventSettings { teamSize: number; minutes: number; rooms?: RoomSettings[] }

export function modeLabel(teamSize: number): string {
  return teamSize === 1 ? "solo" : `teams of ${teamSize}`;
}

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no look-alikes 0/O/1/I/L

/** A new event with a fresh code like 7KQ4. It is not saved: the host calls saveHosted. */
export function createEvent(s: EventSettings, now = new Date()): EventInfo {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const code = Array.from(bytes, b => ALPHABET[b % ALPHABET.length]).join("");
  const end = new Date(now.getTime() + s.minutes * 60_000);
  // built from parts, so the locale's own punctuation can't add stray commas
  const format = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(format.formatToParts(end).map(x => [x.type, x.value]));
  const until = `open until ${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute}`;
  return { code, teams: s.teamSize > 1, mode: modeLabel(s.teamSize), until, rooms: s.rooms };
}

export function lookupEvent(code: string): EventInfo {
  const c = code.trim().toUpperCase();
  const hosted = loadHosted();
  if (hosted?.code === c) return hosted;
  return { code: c, teams: false };
}

const EXAMPLE_TEAMS: Record<string, string[]> = { "loop legends": ["omar", "lina"] };

/** Who is already in this team, or null if the team is new. */
export function teamMembers(team: string): string[] | null {
  return EXAMPLE_TEAMS[team.trim().toLowerCase()] ?? null;
}

export function describeEvent(e: EventInfo): string {
  return [e.mode, e.until].filter(Boolean).join(" · ");
}
