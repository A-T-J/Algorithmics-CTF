// Events and teams. There is no backend yet, so every event code is accepted.
// Only the event hosted in this browser has details; any other code is a solo event with the default rooms.

import type { RoomSettings } from "./heist/settings";
import { loadHosted } from "./storage";

export interface EventInfo {
  code: string;
  /** true when students play in teams */
  teams: boolean;
  /** shown to the student, e.g. "solo" or "team (max 6)" */
  mode?: string;
  /** shown to the student, e.g. "open until Sat 20 Dec, 18:00" */
  until?: string;
  /** the host's room setup, the event's own copy; missing = the default one */
  rooms?: RoomSettings[];
}

/** Most players in one team. Team events have any number of teams, each with up to this many players. */
export const TEAM_MAX = 6;

/** The host's two choices: 1 = solo, TEAM_MAX = teams of up to 6. */
export const TEAM_SIZES: readonly number[] = [1, TEAM_MAX];

export interface EventSettings { teamSize: number; minutes: number; rooms?: RoomSettings[] }

export function modeLabel(teamSize: number): string {
  return teamSize === 1 ? "solo" : `team (max ${TEAM_MAX})`;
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

/* Until there is a server, an event's teams are the ones joined in this browser. */

export const teamsKey = (code: string) => `algoheist.teams.${code.trim().toUpperCase()}`;

export function parseTeams(raw: string | null): TeamInfo[] {
  try {
    const teams: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(teams) ? (teams as TeamInfo[]) : [];
  } catch {
    return [];
  }
}

/** Every team of the event, in the order they were started. */
export const eventTeams = (code: string) => (typeof localStorage === "undefined" ? [] : parseTeams(localStorage.getItem(teamsKey(code))));

/**
 * Puts the player in a team, starting it if the name is new. They leave the team they were in before, and a team
 * left empty goes. Returns the team's name as it is kept, or why they can't join it.
 */
export function joinTeam(code: string, team: string, player: string): { team: string } | { problem: string } {
  const teams = eventTeams(code);
  let target = teams.find(t => sameName(t.name, teamName(team)));
  if (!target) teams.push(target = { name: teamName(team), players: [] });
  const isMe = (p: string) => sameName(p, player);
  if (!target.players.some(isMe)) {
    if (target.players.length >= TEAM_MAX) return { problem: `${target.name} is full.` };
    for (const t of teams) t.players = t.players.filter(p => !isMe(p));
    target.players.push(player);
    localStorage.setItem(teamsKey(code), JSON.stringify(teams.filter(t => t.players.length)));
  }
  return { team: target.name };
}

/** Who is already in this team, or null if it is new. For the parked sign-in card (components/login). */
export const teamMembers = (team: string, code = loadHosted()?.code ?? "") =>
  eventTeams(code).find(t => sameName(t.name, teamName(team)))?.players ?? null;

export function describeEvent(e: EventInfo): string {
  return [e.mode, e.until].filter(Boolean).join(" · ");
}
