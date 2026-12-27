/*
 * What is in the modules players import, `algobot`, `camera` and `lock`. One list for the folders on the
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
  name: "algobot" | "camera" | "lock";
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
  ...(rows ? [{ name: "number_of_rows", info: "How many rows the lock has. Every row is a list." }] : []),
  { name: "length", info: rows ? "How many characters are in each row." : "How many characters the lock has." },
  { name: "possible_characters", info: "Every character the code can use, as a list." },
  { name: "max_tries", info: "Tries before the alarm. None means there is no limit." },
  { name: "tries_used", info: "How many tries you have used so far." },
];
const CLUE: Member = { name: "words", info: "Every word ADAM uses, most used first." };

/** on the map AlgoBot goes from room to room himself */
const GOTO: Member = { name: "goto", args: '("room2")', snippet: '"${room2}"', info: "Sends AlgoBot to a room whose door is open.", first: true };

/** at a room's lock */
const LOCK: Member[] = [
  { name: "connect_to_lock", args: "()", info: "Connects AlgoBot to the lock of the room he is in. Do this before lock.check(). He stays connected when your program ends.", first: true },
  { name: "disconnect_from_lock", args: "()", info: "Disconnects him, so that he can go to another room.", first: true },
];

const CAMERA: Module = { name: "camera", about: "your screen", parts: [{ of: "camera", members: [
  { name: "show", args: '("all")', snippet: '"${all}"', info: 'What your screen shows: one camera, like "room1" or "room2", or "all" four at once.' },
] }] };

/** The modules in one room. `rows`: its lock is a list of rows. `words`: rooms with ADAM's words as a clue.
 *  `rooms`: the program knows the rooms (RunSpec.rooms and cameras), so he has goto and you have their cameras. */
export function modules({ rows, words = false, rooms = false }: { rows: boolean; words?: boolean; rooms?: boolean }): Module[] {
  const lock = [...lockMembers(rows), ...(words ? [CLUE] : [])];
  return [
    algobot([...(rooms ? [GOTO] : []), ...LOCK, ...USEFUL]),
    ...(rooms ? [CAMERA] : []),
    { name: "lock", about: "the keypad on the door", parts: [{ of: "lock", members: lock }] },
  ];
}
