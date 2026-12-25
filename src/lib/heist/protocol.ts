/*
 * Shared types for the heist engine: the page, the Python worker, the director and the robot
 * all speak these. Keep this file free of runtime imports so the worker can use it too.
 */

/** The characters a lock can use. Always shown to Python in ASCII order. */
export const CHARSETS = {
  digits: "0123456789",
  hex: "0123456789ABCDEF",
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  upperDigits: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  letters: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
  lettersDigits: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
  /** the 95 printable ASCII characters, space to ~ */
  printable: Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(""),
} as const;
export type Charset = keyof typeof CHARSETS;

/** One lock for one run. The worker makes the secret; the page never sees it. */
export interface LockSpec {
  /** places, for random codes (a pool code takes its length from the chosen sentence) */
  length: number;
  /** shown to Python as `lock.ALPHABET`, a list in ASCII order */
  alphabet: string;
  secret: { kind: "random"; charset: string } | { kind: "pool"; pool: string[] };
  /** tries before the alarm; null = no limit */
  maxTries: number | null;
}

/** Everything the worker needs for one press of Run. A fresh secret is made for every run. */
export interface RunSpec {
  /** the student's file name, used in tracebacks, e.g. "task2.py" */
  file: string;
  locks: LockSpec[];
  /** true: the lock module has `lock.LOCKS` (the elevator); false: it is the one lock */
  multi: boolean;
  /** `lock.WORDS`, most used first (clue rooms only) */
  words?: string[];
  /** places stay lit once found, and the lock opens when every place has been right once */
  sticky: boolean;
  /** the rooms `algobot.goto()` knows; without it he has no goto (the prologue has it, the rooms don't yet) */
  rooms?: string[];
}

export type Gesture = "wave" | "dance" | "jump" | "yes" | "no" | "thumbs_up" | "punch" | "sit" | "fall" | "turn_left" | "turn_right";
export type Face = "normal" | "angry" | "sad" | "surprised";

/** One `algobot.*` call from Python. */
export type RobotCall =
  | { kind: Gesture }
  | { kind: "say"; text: string }
  | { kind: "face"; name: Face }
  | { kind: "walk"; steps: number }
  | { kind: "goto"; room: string };

/** What the robot plays: the calls, plus the moves the director adds around them. */
export type RobotCommand =
  | RobotCall
  | { kind: "look"; at: "camera" | "keypad" }
  /** type a guess of `length` characters on the keypad */
  | { kind: "type"; length: number }
  | { kind: "react"; mood: "best" | "open" | "alarm" | "error" };

/** Things that happened during a run, in the order Python did them. */
export type RunEvent =
  | { k: "out"; text: string }
  | { k: "err"; text: string }
  | { k: "check"; lock: number; guess: string; right: boolean[]; tries: number; opened: boolean }
  | { k: "alarm"; lock: number; tries: number }
  | { k: "robot"; call: RobotCall };

export type RunStatus = "opened" | "shut" | "alarm" | "error" | "steps" | "stopped";

export interface RunError {
  type: string;
  message: string;
  /** line in the student's file, from 1 */
  line: number | null;
}

export interface RunDone {
  status: RunStatus;
  /** vault checks made in this run */
  checks: number;
  ms: number;
  error?: RunError;
}

export type ToWorker = {
  type: "run";
  runId: number;
  code: string;
  spec: RunSpec;
  /** a shared byte the page writes 2 (SIGINT) into to stop this run; null without cross-origin isolation */
  interrupt: Uint8Array | null;
};

export type FromWorker =
  | { type: "status"; phase: "loading" | "ready" | "failed"; detail?: string }
  | { type: "events"; runId: number; events: RunEvent[] }
  | ({ type: "done"; runId: number } & RunDone);

/** A room of the interactive demo: one of the four existing camera rooms with a preset applied. */
export interface DemoRoom {
  /** camera index in rooms.ts: 0 front door, 1 laser hall, 2 elevator, 3 safe */
  cam: number;
  name: string;
  /** one or two lines over the camera picture */
  brief: string;
  spec: RunSpec;
  starter: string;
  /** example programs to load into the editor: the intended one, and the one that fails here */
  solutions: { label: string; code: string }[];
  hints: [string, string, string];
}

export type Track = "S1" | "L2";
export type Level = "easy" | "normal" | "hard";
