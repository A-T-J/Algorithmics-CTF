/*
 * Shared types for the heist engine: the page, the Python worker, the director and the robot
 * all speak these. Keep this file free of runtime imports so the worker can use it too.
 */

/** The characters a lock can use. Always shown to Python in ASCII order. */
export const CHARSETS = {
  digits: "0123456789",
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  upperDigits: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lettersDigits: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
  /** the 95 printable ASCII characters, space to ~ */
  printable: Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(""),
} as const;
export type Charset = keyof typeof CHARSETS;

/** One lock for one run. The worker makes the secret; the page never sees it. */
export interface LockSpec {
  /** 1: the lock is a list of characters. More: a list of rows, each one a list of characters */
  rows: number;
  /** characters in each row */
  length: number;
  /** shown to Python as `lock.possible_characters`, a list in ASCII order */
  alphabet: string;
  /** a pool's codes are written row after row, `rows * length` characters */
  secret: { kind: "random"; charset: string } | { kind: "pool"; pool: string[] };
  /** tries before the alarm; null = no limit */
  maxTries: number | null;
}

/** Everything the worker needs for one press of Run. A fresh secret is made for every run. */
export interface RunSpec {
  /** the student's file name, used in tracebacks, e.g. "task2.py" */
  file: string;
  /** null where there is nothing to open (the PC before the first room) */
  lock: LockSpec | null;
  /** `lock.words`, most used first (clue rooms only) */
  words?: string[];
  /** right characters stay lit, and the lock opens when each has been right once */
  sticky: boolean;
  /** the rooms `algobot.goto()` may go to now, the ones whose way is open, like ["room1", "room2"]; without it he has no goto */
  rooms?: string[];
  /** the room this program's lock is in, like "room2": he has to be there to try it. Without it he always is (/host, /dev/heist) */
  room?: string;
  /** where AlgoBot is when the program starts: "office" (also when missing), "room1", ... */
  at?: string;
  /** he is still connected to the lock there, from a program before this one (`algobot.connect_to_lock()`) */
  connected?: boolean;
  /** the cameras `camera.show()` can pick, like ["room1", "room2"]; without it there are none on this computer */
  cameras?: string[];
}

export type Gesture = "wave" | "dance" | "jump" | "yes" | "no" | "thumbs_up" | "punch" | "sit" | "fall" | "turn_left" | "turn_right";
export type Face = "normal" | "angry" | "sad" | "surprised";

/** One `algobot.*` call from Python. */
export type RobotCall =
  | { kind: Gesture }
  | { kind: "say"; text: string }
  | { kind: "face"; name: Face }
  | { kind: "walk"; steps: number }
  | { kind: "goto"; room: string }
  /** to the lock of the room he is in: only then does `lock.check()` work, and he can't leave until he is disconnected */
  | { kind: "connect" | "disconnect" };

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
  /** `guess` and `right` go row after row */
  | { k: "check"; guess: string; right: boolean[]; tries: number; opened: boolean }
  | { k: "alarm"; tries: number }
  | { k: "robot"; call: RobotCall }
  /** `camera.show()`: "all", or one of RunSpec.cameras */
  | { k: "camera"; view: string };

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

/** One of the four camera rooms with its settings applied (settings.ts), ready to play. */
export interface DemoRoom {
  /** camera index in rooms.ts: 0 front door, 1 laser hall, 2 elevator, 3 safe */
  cam: number;
  name: string;
  /** one or two lines over the camera picture */
  brief: string;
  /** the same for somebody who tries the lock by hand */
  byHand: string;
  spec: RunSpec;
  starter: string;
  /** the dev demo's other example programs, like the last room's one, which fails here */
  solutions: { label: string; code: string }[];
  hints: [string, string, string];
}
