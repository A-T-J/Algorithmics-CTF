// Events and teams. There is no backend yet, so every event code is accepted.
// A code matching the event hosted in this browser returns that event; S1/L2 codes return example details.

import { loadHosted } from "./storage";

export interface EventInfo {
  code: string;
  /** "Senior 1" or "Level 2"; unknown until the backend exists */
  group?: string;
  /** true when students play in teams */
  teams: boolean;
  /** shown to the student, e.g. "solo" or "teams of 3" */
  mode?: string;
  /** shown to the student, e.g. "open until Sat 20 Dec, 18:00" */
  until?: string;
}

export type Group = "Senior 1" | "Level 2";
export const GROUPS: readonly Group[] = ["Senior 1", "Level 2"];
export const TEAM_SIZES: readonly number[] = [1, 2, 3, 4]; // 1 = solo

export interface EventSettings { group: Group; teamSize: number; minutes: number }

export function modeLabel(teamSize: number): string {
  return teamSize === 1 ? "solo" : `teams of ${teamSize}`;
}

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no look-alikes 0/O/1/I/L

/** A new event with a fresh code like S1-7KQ4. It is not saved: the host calls saveHosted. */
export function createEvent(s: EventSettings, now = new Date()): EventInfo {
  const prefix = s.group === "Senior 1" ? "S1" : "L2";
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const code = prefix + "-" + Array.from(bytes, b => ALPHABET[b % ALPHABET.length]).join("");
  const end = new Date(now.getTime() + s.minutes * 60_000);
  // built from parts, so the locale's own punctuation can't add stray commas
  const format = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(format.formatToParts(end).map(x => [x.type, x.value]));
  const until = `open until ${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute}`;
  return { code, group: s.group, teams: s.teamSize > 1, mode: modeLabel(s.teamSize), until };
}

export function lookupEvent(code: string): EventInfo {
  const c = code.trim().toUpperCase();
  const hosted = loadHosted();
  if (hosted?.code === c) return hosted;
  if (c.startsWith("L2")) return { code: c, group: "Level 2", teams: true, mode: "teams of 3", until: "open until Sun 21 Dec, 12:00" };
  if (c.startsWith("S1")) return { code: c, group: "Senior 1", teams: false, mode: "solo", until: "open until Sat 20 Dec, 18:00" };
  return { code: c, teams: false };
}

const EXAMPLE_TEAMS: Record<string, string[]> = { "loop legends": ["omar", "lina"] };

/** Who is already in this team, or null if the team is new. */
export function teamMembers(team: string): string[] | null {
  return EXAMPLE_TEAMS[team.trim().toLowerCase()] ?? null;
}

export function describeEvent(e: EventInfo): string {
  return [e.group, e.mode, e.until].filter(Boolean).join(" · ");
}
