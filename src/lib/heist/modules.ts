/*
 * What is in the two modules players import, `algobot` and `lock`. One list for the folders on the
 * coding page (ModulesPanel) and the editor's completion (completions.ts); prelude.ts is the Python.
 */

export interface Member {
  name: string;
  /** functions only: the brackets as an example, like `(3)` */
  args?: string;
  /** what completion puts in the brackets, as a CodeMirror snippet */
  snippet?: string;
  info: string;
  /** completion lists it above the others, which are in alphabetical order */
  first?: boolean;
}

export interface Module {
  name: "algobot" | "lock";
  about: string;
  /** `of` is what players write before the dot */
  parts: { of: string; title?: string; members: Member[] }[];
}

const move = (name: string, info: string): Member => ({ name, args: "()", info });

/** they take him somewhere */
const USEFUL: Member[] = [
  { name: "walk", args: "(3)", snippet: "${steps}", info: "Walks 3 steps. A negative number walks backwards." },
  move("turn_left", "Turns a quarter to the left."),
  move("turn_right", "Turns a quarter to the right."),
];

/** only for show */
const FUN: Member[] = [
  move("wave", "Waves at the camera."),
  move("dance", "Dances for 3 seconds."),
  move("jump", "Jumps."),
  move("yes", "Nods."),
  move("no", "Shakes his head."),
  move("thumbs_up", "Thumbs up."),
  move("punch", "Punches straight ahead. Please, not the keypad."),
  move("sit", "Sits down. His next move stands him up."),
  move("fall", "Falls over, then gets up."),
  { name: "say", args: '("Hi!")', snippet: '"${}"', info: "Says something on camera." },
  { name: "face", args: '("sad")', snippet: '"${}"', info: '"normal", "angry", "sad" or "surprised".' },
];

const algobot = (useful: Member[]): Module => ({ name: "algobot", about: "the robot", parts: [
  { of: "algobot", title: "useful", members: useful },
  { of: "algobot", title: "just for fun", members: FUN },
] });

/** The PC in the office, before the first room: AlgoBot can be sent there, and there is no lock yet. */
export const OFFICE_MODULES: Module[] = [algobot([
  { name: "goto", args: '("room1")', snippet: '"${room1}"', info: "Sends AlgoBot to a room.", first: true },
  ...USEFUL,
])];

const lockMembers = (rows: boolean): Member[] => [
  { name: "check", args: "(guess)", snippet: "${guess}", info: `AlgoBot types the guess on the keypad. You get back a list${rows ? " of lists, one for every row," : ""} with True where you were right.` },
  ...(rows ? [{ name: "ROWS", info: "How many rows the lock has. Every row is a list." }] : []),
  { name: "LENGTH", info: rows ? "How many characters are in each row." : "How many characters the lock has." },
  { name: "ALPHABET", info: "Every character the code can use, as a list." },
  { name: "MAX_TRIES", info: "Tries before the alarm. None means there is no limit." },
  { name: "tries", info: "How many tries you have used so far." },
];
const WORDS: Member = { name: "WORDS", info: "Every word ADAM uses, most used first." };

/** The modules in one room. `rows`: its lock is a list of rows. `words`: rooms with ADAM's words as a clue. */
export function modules({ rows, words = false }: { rows: boolean; words?: boolean }): Module[] {
  const lock = [...lockMembers(rows), ...(words ? [WORDS] : [])];
  return [
    algobot(USEFUL),
    { name: "lock", about: "the keypad on the door", parts: [{ of: "lock", members: lock }] },
  ];
}
