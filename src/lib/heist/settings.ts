/*
 * The demo's settings: every knob of every room, chosen by hand, and named setups the user saves.
 * Starter code, hints and example programs come from the Senior 1 rooms (they only use lists).
 */
import { useMemo, useSyncExternalStore } from "react";
import { CHARSETS, type DemoRoom, type LockSpec } from "./protocol";
import { PRESETS } from "./presets";

export type KeyGroup = "digits" | "upper" | "lower" | "symbols" | "space";

const ALNUM = CHARSETS.lettersDigits;
export const KEY_GROUPS: Record<KeyGroup, { label: string; chars: string }> = {
  digits: { label: "0-9", chars: CHARSETS.digits },
  upper: { label: "A-Z", chars: CHARSETS.upper },
  lower: { label: "a-z", chars: "abcdefghijklmnopqrstuvwxyz" },
  symbols: { label: "symbols !?#…", chars: [...CHARSETS.printable].filter(c => c !== " " && !ALNUM.includes(c)).join("") },
  space: { label: "space", chars: " " },
};
const GROUPS = Object.keys(KEY_GROUPS) as KeyGroup[];

export interface RoomSettings {
  /** the room is in the game */
  on: boolean;
  /** null = a new random code on every Run; text = this exact code, every Run */
  code: string | null;
  /** random codes only: which kinds of keys the code is made of (also `vault.ALPHABET`) */
  keys: KeyGroup[];
  /** places, for a random code (your own code has its own length) */
  length: number;
  /** tries before the alarm, per lock; null = no limit */
  tries: number | null;
  /** 1 = one lock (`vault.check`); more = one per floor (`vault.LOCKS`) */
  locks: number;
  /** places stay lit once found */
  sticky: boolean;
  /** an extra line for the brief over the camera (a clue, a joke) */
  note: string;
}

export interface Settings {
  /** the saved setup these settings were loaded from or saved as, if any */
  name: string | null;
  rooms: RoomSettings[];
}

export interface SavedSetup { name: string; rooms: RoomSettings[] }

export const LIMITS = { length: [1, 40], code: 48, locks: [1, 12], tries: [1, 999], note: 90 } as const;

/** The Senior 1 rooms: camera, file, starter code, hints and examples. */
const ROOMS = PRESETS.S1.normal;

const ALL: KeyGroup[] = [...GROUPS];
export const DEFAULT: Settings = {
  name: null,
  rooms: [
    { on: true, code: null, keys: ["digits", "upper"], length: 6, tries: null, locks: 1, sticky: false, note: "" },
    { on: true, code: null, keys: ALL, length: 16, tries: 120, locks: 1, sticky: false, note: "" },
    { on: true, code: null, keys: ["digits"], length: 6, tries: 15, locks: 10, sticky: false, note: "" },
    { on: true, code: "i need a raise ai also likes money", keys: ALL, length: 16, tries: 32, locks: 1, sticky: false, note: "ADAM only types small letters and spaces." },
  ],
};

/** The keys on the keypad (`vault.ALPHABET`), in ASCII order. Your own code gets the whole keypad, so it gives nothing away. */
export function keysOf(s: RoomSettings): string {
  if (s.code != null) return CHARSETS.printable;
  return [...GROUPS.filter(g => s.keys.includes(g)).flatMap(g => [...KEY_GROUPS[g].chars])].sort().join("");
}

/** A random code from the room's keys (to start "my own code" with something). */
export function sampleCode(s: RoomSettings): string {
  const keys = keysOf({ ...s, code: null }) || CHARSETS.upperDigits;
  return Array.from({ length: Math.min(s.length, LIMITS.code) }, () => keys[Math.floor(Math.random() * keys.length)]).join("");
}

/** The brief over the camera, written from the numbers. */
export function describe(s: RoomSettings): string {
  const parts: string[] = [];
  if (s.locks > 1) parts.push(`${s.locks} floors, a lock on each.`);
  parts.push(`${s.code ? s.code.length : s.length} places, ${keysOf(s).length} keys on the keypad.`);
  parts.push(s.tries == null ? "No limit on tries." : `The alarm goes off after ${s.tries} tries${s.locks > 1 ? " per floor" : ""}.`);
  parts.push(s.code ? "The code is the same every Run." : "New code on every Run.");
  if (s.sticky) parts.push("Places stay lit once found.");
  if (s.note.trim()) parts.push(s.note.trim());
  return parts.join(" ");
}

/** A few lines of maths for the settings screen: what each approach costs, and what the budget forces. */
export function maths(s: RoomSettings): { lines: string[]; warn: string | null } {
  const keys = keysOf(s);
  const a = keys.length;
  const length = s.code ? s.code.length : s.length;
  const smart = a + 1, naive = Math.round((length * a) / 2), naiveMax = length * a + 1;
  const per = s.locks > 1 ? " per floor" : "";
  const lines = [
    `Same character in every place: up to ${smart} tries${per}.`,
    `One place at a time: about ${naive}, up to ${naiveMax}${per}.`,
  ];
  if (s.code) {
    const distinct = new Set(s.code).size;
    lines.push(`Your code uses ${distinct} different keys: trying only those needs up to ${distinct + 1}.`);
  }
  if (s.tries == null) lines.push("No limit on tries: any working loop opens it.");
  else if (naive <= s.tries) lines.push(`Budget ${s.tries}: loose. One place at a time can still open it.`);
  else if (smart <= s.tries) lines.push(`Budget ${s.tries}: forces the same-character trick.`);
  else if (s.code && new Set(s.code).size + 1 <= s.tries) lines.push(`Budget ${s.tries}: students need a clue to find which keys your code uses.`);
  else lines.push(`Budget ${s.tries}: too tight. Even the best program can't always open it.`);
  if (s.code) lines.push("Your own code stays the same every Run, so it can also be found by hand over several runs.");

  let warn: string | null = null;
  if (s.code === "") warn = "Type your code (a random one is used until you do).";
  else if (s.code) {
    const bad = [...new Set(s.code)].filter(c => !keys.includes(c));
    if (bad.length) warn = `The keypad can't type: ${bad.join(" ")}. Use plain keyboard characters.`;
  } else if (!a) warn = "Pick at least one kind of key.";
  return { lines, warn };
}

/** A room with the settings applied, on top of its Senior 1 room (camera, file, starter, hints, examples). */
function buildRoom(base: DemoRoom, s: RoomSettings): DemoRoom {
  const keys = keysOf(s) || CHARSETS.upperDigits;
  const one = (): LockSpec => s.code
    ? { length: s.code.length, alphabet: keys, secret: { kind: "pool", pool: [s.code] }, maxTries: s.tries }
    : { length: s.length, alphabet: keys, secret: { kind: "random", charset: keys }, maxTries: s.tries };
  const locks = Array.from({ length: s.locks }, one);
  return {
    ...base,
    brief: describe(s),
    spec: { file: base.spec.file, locks, multi: locks.length > 1, sticky: s.sticky },
  };
}

export function buildRooms(s: Settings): DemoRoom[] {
  return ROOMS.map((room, i) => buildRoom(room, s.rooms[i]));
}

/** The starter code and examples were written for one lock or many; say so when the settings disagree. */
export function shapeWarning(s: Settings, i: number): string | null {
  const multi = s.rooms[i].locks > 1;
  if (ROOMS[i].spec.multi === multi) return null;
  return multi
    ? "This room's starter and examples use vault.check, but with several locks the vault only has vault.LOCKS."
    : "This room's starter and examples use vault.LOCKS, but with one lock there is only vault.check.";
}

const sameRooms = (a: RoomSettings[], b: RoomSettings[]) => JSON.stringify(a) === JSON.stringify(b);

/** What to call the current settings: a saved setup's name, "(changed)" after edits, or "default" / "custom". */
export function settingsLabel(s: Settings, saved: SavedSetup[]): string {
  const setup = saved.find(p => p.name === s.name);
  if (setup) return sameRooms(setup.rooms, s.rooms) ? setup.name : `${setup.name} (changed)`;
  return sameRooms(s.rooms, DEFAULT.rooms) ? "default" : "custom";
}

/* ---------- kept in this browser ---------- */

const SETTINGS_KEY = "algoheist.dev-heist.settings.v3";
const SAVED_KEY = "algoheist.dev-heist.setups";

const validRoom = (r: RoomSettings) => !!r && Array.isArray(r.keys) && r.keys.every(k => k in KEY_GROUPS)
  && (r.code === null || typeof r.code === "string") && typeof r.note === "string";
const validSettings = (v: Settings) => !!v && Array.isArray(v.rooms) && v.rooms.length === 4 && v.rooms.every(validRoom);

const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  addEventListener("storage", cb);
  return () => { listeners.delete(cb); removeEventListener("storage", cb); };
};
const notify = () => listeners.forEach(cb => cb());

function useStored(key: string): string | null {
  return useSyncExternalStore(subscribe, () => localStorage.getItem(key), () => null);
}

function parse<T>(raw: string | null, ok: (v: T) => boolean, fallback: T): T {
  try {
    const v = raw ? (JSON.parse(raw) as T) : null;
    if (v && ok(v)) return v;
  } catch { /* fall through */ }
  return fallback;
}

/** The current settings (the default until something is saved, and during server rendering). */
export function useSettings(): Settings {
  const raw = useStored(SETTINGS_KEY);
  return useMemo(() => parse(raw, validSettings, DEFAULT), [raw]);
}

export function saveSettings(s: Settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  notify();
}

/** The setups the user saved, by name. */
export function useSavedSetups(): SavedSetup[] {
  const raw = useStored(SAVED_KEY);
  return useMemo(() => parse<SavedSetup[]>(raw, v => Array.isArray(v) && v.every(p => typeof p.name === "string" && validSettings(p as Settings)), []), [raw]);
}

/** Save the current rooms under a name (replacing a setup with the same name). */
export function saveSetup(saved: SavedSetup[], name: string, rooms: RoomSettings[]) {
  const next = [...saved.filter(p => p.name !== name), { name, rooms }].sort((a, b) => a.name.localeCompare(b.name));
  localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  notify();
}

export function deleteSetup(saved: SavedSetup[], name: string) {
  localStorage.setItem(SAVED_KEY, JSON.stringify(saved.filter(p => p.name !== name)));
  notify();
}
