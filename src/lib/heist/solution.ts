/*
 * The program that opens a room, written from its settings: the simplest one that always gets there before the
 * alarm. Same Python as the starters (rooms.ts): lists, while, for over lists, enumerate, if.
 */
import { comment, GROUPS, KEY_GROUPS, keysOf, shape, writtenOut, type RoomSettings } from "./settings";

interface Plan {
  /** one: one character of the lock after another. all: the same character everywhere at once */
  way: "one" | "all";
  /** the characters it tries, when it has to try fewer than the whole keypad */
  letters: string | null;
  /** the most tries it can need */
  tries: number;
  /** that is within the room's tries */
  fits: boolean;
}

/** a program stops after 20,000 checks (MAX_CHECKS in prelude.ts) */
const MOST_CHECKS = 20_000;

function plan(s: RoomSettings): Plan {
  const keys = keysOf(s).length, { rows, length, code } = shape(s);
  const budget = Math.min(s.tries ?? Infinity, MOST_CHECKS);
  const last = s.sticky ? 0 : 1;                      // the whole code, checked at the end; with sticky the lock opens by itself

  // where right characters stay lit there is nothing to save, so the same character everywhere is also the simplest
  const each = rows * length * keys + last;
  if (!s.sticky && each <= budget) return { way: "one", letters: null, tries: each, fits: true };
  if (keys + last <= budget || !code) return { way: "all", letters: null, tries: keys + last, fits: keys + last <= budget };

  // your own code: try only the kinds of keys it is made of, or if that is still too many, only its own characters
  const own = [...code];
  const kinds = keysOf({ ...s, code: null, keys: GROUPS.filter(g => own.some(c => KEY_GROUPS[g].chars.includes(c))) });
  const letters = kinds.length + last <= budget ? kinds : [...new Set(own)].sort().join("");
  return { way: "all", letters, tries: letters.length + last, fits: letters.length + last <= budget };
}

/** How the solution works and what it costs, in a sentence. */
export function explain(s: RoomSettings): string {
  const { way, letters, tries, fits } = plan(s);
  const how = way === "one" ? "One character at a time" : letters ? "Only the keys the code uses, everywhere at once" : "The same character everywhere at once";
  if (!fits) return `${how}: up to ${tries} tries, but the alarm goes off after ${s.tries}.`;
  return `${how}: at most ${tries}${s.tries == null ? "" : ` of the ${s.tries}`} tries.`;
}

/** Characters of your own code that no student could type. */
export const untypeable = (s: RoomSettings): string => [...new Set((s.code ?? "").replaceAll("\n", ""))].filter(c => !keysOf(s).includes(c)).join(" ");

/** What is wrong with a room's settings, if anything. */
export function problem(s: RoomSettings): string | null {
  if (s.code != null && !shape(s).code) return "Type your code. Until you do, a random one is used.";
  const bad = untypeable(s);
  if (bad) return `The keypad can't type ${bad}, so nobody could open this.`;
  return plan(s).fits ? null : "Too few tries: even the solution can set off the alarm.";
}

const indent = (lines: string[], by = 1) => lines.map(l => (l ? "    ".repeat(by) + l : l));

/** A list of `char`, or of rows of it: as big as the lock. */
function filled(name: string, char: string, many: boolean): string[] {
  const list = (n: string, size: string, item: string[]) => [`${n} = []`, `while len(${n}) < lock.${size}:`, ...indent(item)];
  return many
    ? list(name, "number_of_rows", [...list("row", "length", [`row.append(${char})`]), `${name}.append(row)`])
    : list(name, "length", [`${name}.append(${char})`]);
}

function oneAtATime(keys: string, many: boolean): string[] {
  const at = many ? "[r][i]" : "[i]";
  const row = [
    "i = 0",
    "while i < lock.length:",
    `    for letter in ${keys}:`,
    ...indent(filled("guess", "'?'", many), 2),
    `        guess${at} = letter`,
    "        result = lock.check(guess)",
    `        if result${at}:`,
    `            code${at} = letter`,
    "    i = i + 1",
  ];
  return many ? ["r = 0", "while r < lock.number_of_rows:", ...indent(row), "    r = r + 1"] : row;
}

/** `short`: the guess written out, for a small lock */
function allAtOnce(keys: string, sticky: boolean, many: boolean, short: string | null): string[] {
  const save = many
    ? ["for r, row in enumerate(result):", "    for i, right in enumerate(row):", "        if right:", "            code[r][i] = letter"]
    : ["for i, right in enumerate(result):", "    if right:", "        code[i] = letter"];
  return [
    `for letter in ${keys}:`,
    ...(short ? [] : indent(filled("guess", "letter", many))),
    ...indent(sticky ? [`lock.check(${short ?? "guess"})`] : [`result = lock.check(${short ?? "guess"})`, ...save]),
  ];
}

/** The solution, as Python. */
export function solution(s: RoomSettings): string {
  const { way, letters } = plan(s), many = shape(s).rows > 1, blank = writtenOut(s, "'?'");
  const keys = letters == null ? "lock.possible_characters" : "letters";
  const search = way === "one" ? oneAtATime(keys, many) : allAtOnce(keys, s.sticky, many, writtenOut(s, "letter"));
  return [
    comment(explain(s)),
    "",
    "import algobot",
    "import lock",
    "",
    "algobot.connect_to_lock()",
    ...(letters == null ? [] : [`letters = '${letters.replace(/[\\']/g, "\\$&")}'`, ""]),
    ...(s.sticky ? search : [...(blank ? [`code = ${blank}`] : filled("code", "'?'", many)), "", ...search, "", "lock.check(code)", "print(code)"]),
    "",
  ].join("\n");
}
