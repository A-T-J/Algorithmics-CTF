/*
 * The programs that open a room, written from its settings, the easiest to teach first: with range, then with an if
 * for every character. Not every student has had enumerate, so that one comes after them.
 * The Fibonacci sequence is worked out instead of searched for: as text, which is shorter, and as a list. So is a code
 * that counts: with the rows that repeat, where that is short, and with a counter.
 */
import { comment, fibonacci, GROUPS, KEY_GROUPS, keysOf, shape, writtenOut, type RoomSettings } from "./settings";

interface Plan {
  /** one: one character of the lock after another. all: the same character everywhere at once. text, list: the Fibonacci sequence,
   *  added up. repeat, count: a code that counts, as rows that come again and with a counter */
  way: "one" | "all" | "text" | "list" | "repeat" | "count";
  /** the characters it tries, when it has to try fewer than the whole keypad */
  letters: string | null;
  /** the most tries it can need */
  tries: number;
  /** that is within the room's tries */
  fits: boolean;
}

/** a program stops after 20,000 checks (MAX_CHECKS in prelude.ts) */
const MOST_CHECKS = 20_000;
const budgetOf = (s: RoomSettings) => Math.min(s.tries ?? Infinity, MOST_CHECKS);

/** Of a lock that counts: after how many rows it is the same again, if that is one or two and they fill the lock. Otherwise 0. */
function repeats({ rows, length }: RoomSettings): number {
  const every = length === 10 ? 1 : length === 5 ? 2 : 0;
  return every && rows > every && rows % every === 0 ? every : 0;
}

function plan(s: RoomSettings): Plan {
  if (s.fibonacci) return { way: s.rows > 1 ? "list" : "text", letters: null, tries: 1, fits: true };
  if (s.counting) return { way: repeats(s) ? "repeat" : "count", letters: null, tries: 1, fits: true };
  const keys = keysOf(s).length, { code } = shape(s), budget = budgetOf(s);
  const last = s.sticky ? 0 : 1;                      // the whole code, checked at the end; with sticky the lock opens by itself
  if (keys + last <= budget || !code) return { way: "all", letters: null, tries: keys + last, fits: keys + last <= budget };

  // your own code: try only the kinds of keys it is made of, or if that is still too many, only its own characters
  const own = [...code];
  const kinds = keysOf({ ...s, code: null, word: false, keys: GROUPS.filter(g => own.some(c => KEY_GROUPS[g].chars.includes(c))) });
  const letters = kinds.length + last <= budget ? kinds : [...new Set(own)].sort().join("");
  return { way: "all", letters, tries: letters.length + last, fits: letters.length + last <= budget };
}

/** How the solution works and what it costs, in a sentence. */
export function explain(s: RoomSettings, { way, letters, tries, fits }: Plan = plan(s)): string {
  if (way === "text" || way === "list") return `It works out the whole sequence first, as ${way === "text" ? "text" : "a list"}, so it needs only 1 try.`;
  if (way === "repeat") return "It adds the rows that repeat, again and again, so it needs only 1 try.";
  if (way === "count") return "It counts with i and keeps the last digit, so 10 is 0. It needs only 1 try.";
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

const NEXT_NUMBER = ["c = a + b", "a = b", "b = c"];

/** The Fibonacci sequence as text, for a lock with one row. The last number can be too long for it: then the end is cut off. */
function addUpText(length: number): string[] {
  return [
    "code = ''",
    "a = 1",
    "b = 1",
    "while len(code) < lock.length:",
    "    code = code + str(a)",
    ...indent(NEXT_NUMBER),
    "",
    `lock.check(${fibonacci(length).length > length ? "code[:lock.length]" : "code"})`,
  ];
}

/** The same as a list, digit after digit until the lock is full. */
function addUpList(many: boolean): string[] {
  const size = many ? "number_of_rows" : "length";
  const add = many ? ["row.append(digit)", "if len(row) == lock.length:", "    code.append(row)", "    row = []"] : ["code.append(digit)"];
  return [
    "code = []",
    ...(many ? ["row = []"] : []),
    "a = 1",
    "b = 1",
    `while len(code) < lock.${size}:`,
    "    for digit in str(a):",
    `        if len(code) < lock.${size}:`,
    ...indent(add, 3),
    ...indent(NEXT_NUMBER),
    "",
    "lock.check(code)",
    "print(code)",
  ];
}

/** A code that counts, for a lock whose rows repeat: the loop adds them, already written out. */
function addRows(s: RoomSettings): string[] {
  const every = repeats(s), { length, code } = shape(s);
  const row = (r: number) => `guess.append([${[...code!.slice(r * length, (r + 1) * length)].map(d => `"${d}"`).join(", ")}])`;
  return ["guess = []", `for i in range(${s.rows / every}):`, ...indent(Array.from({ length: every }, (_, r) => row(r))), "", "lock.check(guess)"];
}

/** The same for any lock, one digit after another. */
const countUp = (many: boolean): string[] => (many ? [
  "i = 1",
  "guess = []",
  "for r in range(lock.number_of_rows):",
  "    row = []",
  "    for n in range(lock.length):",
  "        row.append(str(i % 10))",
  "        i = i + 1",
  "    guess.append(row)",
  "",
  "lock.check(guess)",
] : ["guess = []", "for i in range(1, lock.length + 1):", "    guess.append(str(i % 10))", "", "lock.check(guess)"]);

/** How the characters that were right get from `result` into `code`. ifs: an if for every character, for a small lock */
type Save = "enumerate" | "range" | "ifs";

function saveRight(s: RoomSettings, save: Save): string[] {
  const { rows, length } = shape(s), many = rows > 1;
  const one = (at: string | number) => [`if result[${at}] == True:`, `    code[${at}] = letter`];
  if (save === "ifs") return Array.from({ length }, (_, i) => one(i)).flat();
  if (save === "range") {
    return many
      ? ["for r in range(lock.number_of_rows):", "    for i in range(lock.length):", "        if result[r][i] == True:", "            code[r][i] = letter"]
      : [`for i in range(${writtenOut(s, "") == null ? "lock.length" : length}):`, ...indent(one("i"))];
  }
  return many
    ? ["for r, row in enumerate(result):", "    for i, right in enumerate(row):", "        if right:", "            code[r][i] = letter"]
    : ["for i, right in enumerate(result):", "    if right:", "        code[i] = letter"];
}

function allAtOnce(s: RoomSettings, keys: string, save: Save): string[] {
  const many = shape(s).rows > 1;
  const short = s.word ? "letter * lock.length" : writtenOut(s, "letter");   // the guess in one go: a word is text, and a small lock is written out
  return [
    `for letter in ${keys}:`,
    ...(short ? [] : indent(filled("guess", "letter", many))),
    ...indent(s.sticky ? [`lock.check(${short ?? "guess"})`] : [`result = lock.check(${short ?? "guess"})`, ...saveRight(s, save)]),
  ];
}

/** Every solution, as Python, in the order the host sees them. Where right characters stay lit there is nothing to save, so there is only one. */
export function solutions(s: RoomSettings): string[] {
  const first = plan(s);
  if (first.way === "repeat") return [write(s, first), write(s, { ...first, way: "count" })];
  if (first.way === "count") return [write(s, first)];
  if (first.way === "text") return [write(s, first), write(s, { ...first, way: "list" })];
  if (s.sticky || first.way === "list") return [write(s, first)];
  const saves: Save[] = writtenOut(s, "") == null ? ["range", "enumerate"] : ["range", "ifs", "enumerate"];
  // the slow way, where there are tries enough for it
  const { rows, length } = shape(s), tries = rows * length * keysOf(s).length + 1;
  const slow: Plan[] = tries <= budgetOf(s) ? [{ way: "one", letters: null, tries, fits: true }] : [];
  return [...saves.map(save => write(s, first, save)), ...slow.map(p => write(s, p))];
}

function write(s: RoomSettings, p: Plan, save: Save = "range"): string {
  const { way, letters } = p, many = shape(s).rows > 1, blank = writtenOut(s, "'?'");
  const keys = letters == null ? "lock.possible_characters" : "letters";
  const sequence = way === "text" ? addUpText(shape(s).length) : way === "list" ? addUpList(many)
    : way === "repeat" ? addRows(s) : way === "count" ? countUp(many) : null;
  const search = way === "one" ? oneAtATime(keys, many) : allAtOnce(s, keys, save);
  return [
    comment(explain(s, p)),
    "",
    "import algobot",
    "import lock",
    "",
    "algobot.connect_to_lock()",
    ...(letters == null ? [] : [`letters = '${letters.replace(/[\\']/g, "\\$&")}'`, ""]),
    ...(sequence ?? (s.sticky ? search : [...(blank ? [`code = ${blank}`] : filled("code", "'?'", many)), "", ...search, "", "lock.check(code)", "print(code)"])),
    "",
  ].join("\n");
}
