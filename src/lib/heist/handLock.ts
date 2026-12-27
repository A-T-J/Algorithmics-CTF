/*
 * The same lock, tried by a person at its keypad: no Python, on the page. The rules are not written a second time:
 * each code is one run of the program's own lock (prelude.ts), so hand and program can't drift apart.
 */
import type { LockView } from "./director";
import { createHeistRun, type HeistRun } from "./prelude";
import type { LockSpec, RunEvent } from "./protocol";

export interface HandLock {
  readonly spec: LockSpec;
  /** the last guess on it, or null */
  readonly view: LockView | null;
  /** Try a guess of rows * length characters. After an alarm, or once it is open, the next guess starts a new code. */
  check(guess: string): LockView;
}

/** `codes`: the lock with its code, asked once for every new one (an event's come from the server); without it, `spec` makes its own. */
export function createHandLock(spec: LockSpec, sticky: boolean, codes: () => LockSpec = () => spec): HandLock {
  const size = spec.rows * spec.length;
  let run: HeistRun | null = null;
  let view: LockView | null = null;

  /** What the lock answers. Like the playback (director.ts): sticky characters found before stay on it, and so does it all at the alarm. */
  function answer(e: RunEvent) {
    if (e.k === "alarm") view = { guess: view?.guess ?? "", right: view?.right ?? [], tries: e.tries, opened: false, alarm: true };
    if (e.k !== "check") return;
    const kept = sticky ? view : null;
    const keep = (i: number) => !e.right[i] && !!kept?.right[i];
    view = {
      guess: kept ? Array.from(e.guess, (c, i) => (keep(i) ? Array.from(kept.guess)[i] : c)).join("") : e.guess,
      right: e.right.map((r, i) => r || keep(i)),
      tries: e.tries,
      opened: e.opened,
      alarm: false,
    };
  }

  return {
    spec,
    get view() {
      return view;
    },
    check(guess) {
      if (!run || view?.opened || view?.alarm) {
        view = null;
        run = createHeistRun({ file: "", lock: codes(), sticky, connected: true }, answer);
      }
      // too long is cut, too short is filled up with spaces: the keypad never complains
      const typed = Array.from(guess).slice(0, size);
      run.api.check(typed.join("") + " ".repeat(size - typed.length));
      return view!;
    },
  };
}
