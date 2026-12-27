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

/** Teams that already exist, so the join screen has a list to show until there is a backend. */
const EXAMPLE_TEAMS: TeamInfo[] = [
  { name: "loop legends", players: ["omar", "lina"] },
  { name: "debug squad", players: ["maya", "sam", "nora"] },
];

const TEAMS = "algoheist.teams.";

/** Every team of the event: the example ones, with the ones joined in this browser over them. */
function allTeams(code: string): TeamInfo[] {
  const teams = EXAMPLE_TEAMS.map(t => ({ name: t.name, players: [...t.players] }));
  if (typeof localStorage === "undefined") return teams;
  try {
    const saved = JSON.parse(localStorage.getItem(TEAMS + code.trim().toUpperCase()) ?? "[]") as TeamInfo[];
    for (const t of Array.isArray(saved) ? saved : []) {
      const same = teams.find(x => x.name.toLowerCase() === t.name.toLowerCase());
      if (same) same.players = [...t.players];
      else teams.push({ name: t.name, players: [...t.players] });
    }
  } catch { /* start from the examples */ }
  return teams;
}

/** The teams a student can join in this event: every team with room for one more. */
export function eventTeams(code: string): TeamInfo[] {
  return allTeams(code).filter(t => t.players.length < TEAM_MAX);
}

/** Puts the student in their team here (a new team if the name is new), for this browser's copy of the event. */
export function joinTeam(code: string, team: string, player: string): void {
  if (typeof localStorage === "undefined") return;
  const c = code.trim().toUpperCase(), name = team.trim();
  const teams = allTeams(c);
  let found = teams.find(t => t.name.toLowerCase() === name.toLowerCase());
  if (!found) {
    found = { name, players: [] };
    teams.push(found);
  }
  if (!found.players.some(p => p.toLowerCase() === player.toLowerCase())) found.players.push(player);
  localStorage.setItem(TEAMS + c, JSON.stringify(teams));
}

export function describeEvent(e: EventInfo): string {
  return [e.mode, e.until].filter(Boolean).join(" · ");
}
