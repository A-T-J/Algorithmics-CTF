/*
 * The rooms' setup: every knob of every room, chosen by hand, and named setups the user saves. The host
 * sets up an event with it (/host), and the dev demo plays with it (/dev/heist).
 * The rooms' names, starter code and hints are in rooms.ts, and the program that opens them in solution.ts.
 */
import { useMemo, useSyncExternalStore } from "react";
import type { Room } from "@/lib/api";
import { CHARSETS, type DemoRoom, type LockSpec } from "./protocol";
import { ROOMS } from "./rooms";

export type KeyGroup = "digits" | "upper" | "lower" | "symbols" | "space";

const ALNUM = CHARSETS.lettersDigits;
export const KEY_GROUPS: Record<KeyGroup, { label: string; chars: string }> = {
  digits: { label: "0-9", chars: CHARSETS.digits },
  upper: { label: "A-Z", chars: CHARSETS.upper },
  lower: { label: "a-z", chars: "abcdefghijklmnopqrstuvwxyz" },
  symbols: { label: "!?#…", chars: [...CHARSETS.printable].filter(c => c !== " " && !ALNUM.includes(c)).join("") },
  space: { label: "space", chars: " " },
};
export const GROUPS = Object.keys(KEY_GROUPS) as KeyGroup[];

export interface RoomSettings {
  /** false = the room is skipped */
  on: boolean;
  /** null = a new random code on every Run; text = this exact code, every Run, one line for each row of the lock */
  code: string | null;
  /** the code is the digits of 1, 1, 2, 3, 5, 8, 13... as many as fit in the lock (setups saved before this don't say) */
  fibonacci?: boolean;
  /** the code counts, 1, 2, 3... 9, 0, and starts again until the lock is full (nor this) */
  counting?: boolean;
  /** `code` is one word, and the keypad has only letters (nor this) */
  word?: boolean;
  /** random codes only: which kinds of keys the code is made of (also `lock.possible_characters`) */
  keys: KeyGroup[];
  /** not for your own code: 1 = the lock is a list of characters; more = a list of rows, each one a list of characters */
  rows: number;
  /** not for your own code: characters in each row */
  length: number;
  /** tries before the alarm; null = no limit */
  tries: number | null;
  /** right characters stay lit once found */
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

/** `counting`: more rows, so that nobody types them by hand, but short ones, which are shown in the starter */
export const LIMITS = { rows: [1, 12], length: [1, 40], tries: [1, 999], note: 90, counting: { rows: [1, 14], length: [1, 10] } } as const;

export const ROOM_NAMES: readonly string[] = ROOMS.map(r => r.name);

const ALL: KeyGroup[] = [...GROUPS];
export const DEFAULT: Settings = {
  name: null,
  rooms: [
    { on: true, code: null, keys: ["digits", "upper"], rows: 1, length: 6, tries: null, sticky: true, note: "" },
    { on: true, code: null, keys: ["digits", "upper"], rows: 1, length: 6, tries: 50, sticky: false, note: "" },
    { on: true, code: null, keys: ["digits"], rows: 10, length: 6, tries: 15, sticky: false, note: "" },
    { on: true, code: "i need a raise ai also likes money", keys: ALL, rows: 1, length: 16, tries: 32, sticky: false, note: "ADAM only types small letters and spaces." },
  ],
};

/** Where a room's code comes from. */
export type CodeKind = "random" | "own" | "fibonacci" | "counting" | "word";
export const codeKind = (s: RoomSettings): CodeKind =>
  s.fibonacci ? "fibonacci" : s.counting ? "counting" : s.code == null ? "random" : s.word ? "word" : "own";

/**
 * What changes in a room when another kind of code is picked. Counting and the word are whole puzzles: they bring a
 * lock and an alarm that suit them, and leaving them brings back the ones the room has by default (`usual`).
 */
export function pickCode(s: RoomSettings, kind: CodeKind, usual: RoomSettings): Partial<RoomSettings> {
  const is = { code: null, fibonacci: kind === "fibonacci", counting: kind === "counting", word: kind === "word" };
  const note = s.note === usual.note ? "" : s.note;     // the default one is a clue to the default code
  if (kind === "counting") return { ...is, rows: 14, length: 5, tries: 5, sticky: false, note };
  if (kind === "word") return { ...is, code: "ILoveCoffee", tries: 60, sticky: true, note };
  const { rows, length, tries, sticky } = s.counting || s.word ? usual : s, lock = { rows, length, tries, sticky };
  return { ...is, ...lock, code: kind === "own" ? sampleCode({ ...s, ...lock }) : null };
}

/** The keys on the keypad (`lock.possible_characters`), in ASCII order. Your own code gets the whole keypad, so it gives nothing away. */
export function keysOf(s: RoomSettings): string {
  if (s.fibonacci || s.counting) return CHARSETS.digits;
  if (s.word) return KEY_GROUPS.upper.chars + KEY_GROUPS.lower.chars;
  if (s.code != null) return CHARSETS.printable;
  return [...GROUPS.filter(g => s.keys.includes(g)).flatMap(g => [...KEY_GROUPS[g].chars])].sort().join("");
}

/** The numbers of the sequence written one after another, until there are at least `count` digits. Even the biggest lock (12 rows of 40) needs no number too big for JavaScript. */
export function fibonacci(count: number): string {
  let digits = "";
  for (let a = 1, b = 1; digits.length < count; [a, b] = [b, a + b]) digits += a;
  return digits;
}

/** The lock's rows, and its code if that is the same every Run: row after row, short rows of your own filled up with spaces. */
export function shape(s: RoomSettings): { rows: number; length: number; code: string | null } {
  if (s.fibonacci) return { rows: s.rows, length: s.length, code: fibonacci(s.rows * s.length).slice(0, s.rows * s.length) };
  if (s.counting) return { rows: s.rows, length: s.length, code: Array.from({ length: s.rows * s.length }, (_, i) => (i + 1) % 10).join("") };
  const lines = (s.code ?? "").replace(/\n+$/, "").split("\n");
  const length = Math.max(...lines.map(l => l.length));
  if (!length) return { rows: s.rows, length: s.length, code: null };
  return { rows: lines.length, length, code: lines.map(l => l.padEnd(length)).join("") };
}

/** A random code from the room's keys (to start "my own code" with something). */
export function sampleCode(s: RoomSettings): string {
  const keys = keysOf({ ...s, code: null, fibonacci: false, counting: false, word: false }) || CHARSETS.upperDigits;
  const row = () => Array.from({ length: s.length }, () => keys[Math.floor(Math.random() * keys.length)]).join("");
  return Array.from({ length: s.rows }, row).join("\n");
}

/** "6 characters" or "2 rows of 6 characters" */
function size(s: RoomSettings): string {
  const { rows, length } = shape(s), each = `${length} character${length === 1 ? "" : "s"}`;
  return rows > 1 ? `${rows} rows of ${each}` : each;
}

const SAME_CODE = "The code is the same every Run.", NEW_CODE = "New code on every Run.", EACH_RUN = new RegExp(` ?(${SAME_CODE}|${NEW_CODE})`);
const FIBONACCI = "The code is the digits of the Fibonacci sequence: 1, 1, 2, 3...";
const COUNTING = "The code counts: 1, 2, 3... 9, 0, and starts again.";

/** "11 letters, capital and small", for a word */
function letters(word: string): string {
  const both = word !== word.toLowerCase() && word !== word.toUpperCase();
  return `${word.length} letter${word.length === 1 ? "" : "s"}${both ? ", capital and small" : ""}`;
}
const alarm = (s: RoomSettings) => (s.tries == null ? "No limit on tries." : `The alarm goes off after ${s.tries} ${s.tries === 1 ? "try" : "tries"}.`);
const lit = (s: RoomSettings) => (s.sticky ? [`Right ${s.word ? "letters" : "characters"} stay lit.`] : []);
const clue = (s: RoomSettings) => (s.note.trim() ? [s.note.trim()] : []);

/** The room's rules in sentences, written from the numbers. `hand`: for somebody at the keypad, who doesn't press Run. */
function facts(s: RoomSettings, hand = false): string[] {
  const { code } = shape(s);
  return [
    s.word && code ? `${letters(code)}.` : `${size(s)}, ${keysOf(s).length} keys on the keypad.`,
    alarm(s),
    ...(s.fibonacci ? [FIBONACCI] : s.counting ? [COUNTING] : hand ? [] : [code ? SAME_CODE : NEW_CODE]),
    ...lit(s),
    ...clue(s),
  ];
}

/** The brief over the camera. */
export const describe = (s: RoomSettings): string => facts(s).join(" ");

/** A room in a few words, for lists of rooms. */
export function summary(s: RoomSettings): string {
  if (!s.on) return "skipped";
  const { code } = shape(s);
  return [
    s.fibonacci ? `fibonacci sequence, ${size(s)}` : s.counting ? `counting, ${size(s)}`
      : s.word && code ? `secret word, ${letters(code)}` : code ? `own code, ${size(s)}` : `${size(s)}, ${keysOf(s).length} keys`,
    s.tries == null ? "no alarm" : `${s.tries} tries`,
    s.sticky && "right ones stay lit",
  ].filter(Boolean).join(", ");
}

/** The code under a written starter's comments, for a lock that is a list and for one with rows. */
const ONE_ROW = `code = []
while len(code) < lock.length:
    code.append('?')

# Your code here

lock.check(code)
print(code)
`;
const MANY_ROWS = `code = []
while len(code) < lock.number_of_rows:
    row = []
    while len(row) < lock.length:
        row.append('?')
    code.append(row)

# Your code here

lock.check(code)
print(code)
`;
/** The same for a code you can work out: nothing to guess, so nothing in it yet. */
const EMPTY = `code = []

# Your code here

lock.check(code)
print(code)
`;

/** What a starter's comments and example guess depend on. */
const lockOf = (s: RoomSettings) => JSON.stringify([shape(s), keysOf(s), s.tries, s.sticky]);

/** A guess with the same thing everywhere, written out: [letter, letter, letter]. Null if the lock is too big for that. */
export function writtenOut(s: RoomSettings, item: string): string | null {
  const { rows, length } = shape(s);
  return rows === 1 && length <= 6 ? `[${Array<string>(length).fill(item).join(", ")}]` : null;
}

/** The first line of code where right characters stay lit: there is nothing to save, so it is one check. */
function oneCheck(s: RoomSettings): string | null {
  const keys = keysOf(s), first = keys.includes("A") ? "A" : keys[0];
  const guess = s.sticky && first ? writtenOut(s, `'${first}'`) : null;
  return guess && `lock.check(${guess})\n\n# Your code here\n`;
}

/** A Python comment, wrapped to fit the editor. */
export const comment = (text: string) => text.replace(/(\S.{0,53}(?=\s|$)|\S+)\s*/g, "# $1\n").trimEnd();

/** The first rows of a lock that counts, as the list they are: enough to see how it goes on. */
function picture(s: RoomSettings): string[] {
  const { rows, length, code } = shape(s), shown = Math.min(rows, 4);
  const row = (r: number) => `[${[...code!.slice(r * length, (r + 1) * length)].join(", ")}]`;
  if (rows === 1) return [row(0)];
  return Array.from({ length: shown }, (_, r) => (r ? " " : "[") + row(r) + (r < shown - 1 ? "," : rows > shown ? ", ... ]" : "]"));
}

/** What the starter of a whole puzzle says, and the code under it. Null for the other kinds of code. */
function puzzle(s: RoomSettings): { says: string[]; code: string } | null {
  const { rows, code } = shape(s);
  if (s.counting) {
    return {
      says: [`This lock is ${rows === 1 ? "one list" : `a list of ${rows} rows`}:`, ...picture(s), 'Every digit is text: "1", not 1.', ...clue(s)],
      code: "guess = []\n\nlock.check(guess)\n",
    };
  }
  if (!s.word || !code) return null;
  return {
    says: [`The code is ${letters(code)}.`, ...lit(s), "lock.possible_characters is a list of all the letters.", ...(s.tries == null ? [] : [alarm(s)]), ...clue(s)],
    code: "print(lock.possible_characters)\nguess = []\n\nlock.check(guess)\n",
  };
}

/** The code in the editor at first: the room's own while it has the default numbers, which that one states; otherwise written from the settings. */
function starter(i: number, s: RoomSettings): string {
  const own = ROOMS[i].starter;
  if (lockOf(s) === lockOf(DEFAULT.rooms[i])) return own;
  const many = shape(s).rows > 1, ready = puzzle(s);
  const comments = ready ? [] : [
    ...facts(s),
    ...(many ? ["The lock is a list of rows, and every row is a list of characters."] : []),
    ...(s.fibonacci ? [
      "Every number is the two before it added up: 1 + 2 = 3.",
      `Every character is one digit, as text: 13 is '1' and '3'.${many ? " When a row is full, the next digit starts a new one." : ""}`,
    ] : ["lock.possible_characters holds every character the code can use."]),
    "lock.check(guess) says True or False for every character.",
  ];
  return [
    own.split("\n", 1)[0],                           // "# Task 1 - The front door"
    ...comments.map(comment),
    ...(ready?.says.map(line => (line.length > 54 ? comment(line) : `# ${line}`)) ?? []),      // the picture keeps its spaces
    "",
    "import algobot",
    "import lock",
    "",
    "algobot.connect_to_lock()",
    ...(ready ? [`\n${ready.code}`] : [s.fibonacci ? EMPTY : oneCheck(s) ?? (many ? MANY_ROWS : ONE_ROW)]),
  ].join("\n");
}

/** A room with the settings applied. */
function buildRoom(s: RoomSettings, i: number): DemoRoom {
  const { cam, name, file, solutions, hints } = ROOMS[i];
  const keys = keysOf(s) || CHARSETS.upperDigits, { rows, length, code } = shape(s);
  const lock: LockSpec = {
    rows, length, alphabet: keys, maxTries: s.tries,
    secret: code ? { kind: "pool", pool: [code] } : { kind: "random", charset: keys },
  };
  return {
    cam, name, solutions, hints,
    brief: describe(s),
    byHand: facts(s, true).join(" "),
    starter: starter(i, s),
    spec: { file, lock, sticky: s.sticky },
  };
}

/** A room as the server sends it (lib/api.ts), ready to play. It has no codes in it: every run brings its own. */
export function playable({ number, name, brief, starter, file, lock, sticky, words }: Room): DemoRoom {
  const { solutions, hints } = ROOMS[number - 1];
  return {
    cam: number - 1, name, brief, starter, solutions, hints,
    byHand: brief.replace(EACH_RUN, ""),
    spec: { file, sticky, ...(words ? { words } : {}), lock: { ...lock, secret: { kind: "random", charset: lock.alphabet } } },
  };
}

/** All four rooms, the ones that are off included (see RoomSettings.on). */
export const buildRooms = (rooms: RoomSettings[]): DemoRoom[] => rooms.map(buildRoom);

const values = (rooms: RoomSettings[]) => JSON.stringify(rooms.map(r => [r.on, r.code, !!r.fibonacci, !!r.counting, !!r.word, r.keys, r.rows, r.length, r.tries, r.sticky, r.note]));
const sameRooms = (a: RoomSettings[], b: RoomSettings[]) => values(a) === values(b);

export const isDefault = (rooms: RoomSettings[]) => sameRooms(rooms, DEFAULT.rooms);

/** What to call the current settings: a saved setup's name, "(changed)" after edits, or "default" / "custom". */
export function settingsLabel(s: Settings, saved: SavedSetup[]): string {
  const setup = saved.find(p => p.name === s.name);
  if (setup) return sameRooms(setup.rooms, s.rooms) ? setup.name : `${setup.name} (changed)`;
  return isDefault(s.rooms) ? "default" : "custom";
}

/* ---------- kept in this browser ---------- */

// named after the dev demo, where they started; renaming them would lose saved setups

const SETTINGS_KEY = "algoheist.dev-heist.settings.v3";
const SAVED_KEY = "algoheist.dev-heist.setups";

const validRoom = (r: RoomSettings) => !!r && Array.isArray(r.keys) && r.keys.every(k => k in KEY_GROUPS)
  && (r.code === null || typeof r.code === "string") && typeof r.note === "string" && r.rows >= 1 && r.length >= 1;
export const validRooms = (rooms: RoomSettings[] | undefined): rooms is RoomSettings[] =>
  Array.isArray(rooms) && rooms.length === 4 && rooms.every(validRoom) && rooms.some(r => r.on);
const validSettings = (v: Settings) => !!v && validRooms(v.rooms);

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

/** Rooms saved before the lock had rows said `locks` (floors). */
const renamed = (key: string, v: unknown) =>
  key === "rooms" && Array.isArray(v) ? v.map(({ locks, ...r }: RoomSettings & { locks?: number }) => ({ ...r, rows: r.rows ?? locks ?? 1 })) : v;

function parse<T>(raw: string | null, ok: (v: T) => boolean, fallback: T): T {
  try {
    const v = raw ? (JSON.parse(raw, renamed) as T) : null;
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
  return useMemo(() => parseSetups(raw), [raw]);
}

const parseSetups = (raw: string | null) =>
  parse<SavedSetup[]>(raw, v => Array.isArray(v) && v.every(p => typeof p.name === "string" && validSettings(p as Settings)), []);

/** The same, outside React. */
export const loadSetups = () => parseSetups(localStorage.getItem(SAVED_KEY));

export function replaceSetups(setups: SavedSetup[]) {
  localStorage.setItem(SAVED_KEY, JSON.stringify([...setups].sort((a, b) => a.name.localeCompare(b.name))));
  notify();
}

/** Where else a setup goes when it is saved or deleted: the teacher's account, while they are on /host. */
let account: { save(s: SavedSetup): void; remove(name: string): void } | null = null;
export const keepSetupsIn = (a: typeof account) => { account = a; };

/** Save the current rooms under a name (replacing a setup with the same name). */
export function saveSetup(saved: SavedSetup[], name: string, rooms: RoomSettings[]) {
  replaceSetups([...saved.filter(p => p.name !== name), { name, rooms }]);
  account?.save({ name, rooms });
}

export function deleteSetup(saved: SavedSetup[], name: string) {
  replaceSetups(saved.filter(p => p.name !== name));
  account?.remove(name);
}
