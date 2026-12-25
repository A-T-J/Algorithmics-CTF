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

const LOCK: Member[] = [
  { name: "check", args: "(guess)", snippet: "${guess}", info: "AlgoBot types the guess on the keypad. You get back a list with True for every right place." },
  { name: "LENGTH", info: "How many places the code has." },
  { name: "ALPHABET", info: "Every character the code can use, as a list." },
  { name: "MAX_TRIES", info: "Tries before the alarm. None means there is no limit." },
  { name: "tries", info: "How many tries you have used so far." },
];
const LOCKS: Member = { name: "LOCKS", info: "A list of locks, one per floor. Go through it with: for floor in lock.LOCKS:" };
const WORDS: Member = { name: "WORDS", info: "Every word ADAM uses, most used first." };

/** The modules in one room. `multi`: the elevator, where `lock` only has the list of locks. `words`: rooms with ADAM's words as a clue. */
export function modules({ multi, words = false }: { multi: boolean; words?: boolean }): Module[] {
  const lock = [...(multi ? [LOCKS] : LOCK), ...(words ? [WORDS] : [])];
  return [
    { name: "algobot", about: "the robot", parts: [
      { of: "algobot", title: "useful", members: USEFUL },
      { of: "algobot", title: "just for fun", members: FUN },
    ] },
    { name: "lock", about: "the keypad on the door", parts: [{ of: "lock", members: lock }, ...(multi ? [{ of: "floor", members: LOCK }] : [])] },
  ];
}
