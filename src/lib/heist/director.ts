/*
 * The director: replays one run's events at a pace a student can watch.
 *
 * The Python worker runs the program at full speed and streams RunEvents. The director plays them back in order
 * on the output pane, the lock panel and the robot (docs/ctf-plan.md, Part 3 §5 and §6):
 * - the speed ladder: checks 1-3 at 1x, 4-10 at 3x, then a turbo sized so the rest takes about 8 s;
 * - at 8x and more the robot stops typing each guess, and the lock panel shows at most ~20 views a second;
 * - a new best is held for 0.25 s; the check that opens the lock, or the alarm, always plays at 1x;
 * - the first 12 cosmetic robot calls play at 1x; later ones are dropped (and counted) while the speed is 3x or more;
 * - prints appear when the playhead reaches them; skip() applies everything that is left at once.
 *
 * Pure TS: no React, no DOM. Time comes from setTimeout only.
 */
import type { RobotCall, RobotCommand, RunDone, RunEvent } from "./protocol";

export type SpeedMode = "auto" | "1x" | "max";

/** `guess` and `right` go row after row */
export interface LockView { guess: string; right: boolean[]; tries: number; opened: boolean; alarm: boolean }

export interface DirectorOutputs {
  print(text: string, kind: "out" | "err" | "say" | "sys"): void;
  lock(view: LockView): void;
  /** resolves when the robot has played it (the robot scales its own speed by setRate) */
  robot(cmd: RobotCommand): Promise<void>;
  /** put a camera on the screen: "all" or a room, like "room2" */
  camera(view: string): void;
  setRate(rate: number): void;
  /** VCR label on the camera: "PLAY", "FF x8", "SKIP", or "" */
  osd(label: string): void;
  /** the lock opened, so the door should too */
  opened(): void;
  alarm(): void;
  /** everything has been played */
  end(done: RunDone): void;
}

export interface DirectorOptions {
  mode?: SpeedMode;
  /** right characters stay lit (RunSpec.sticky) */
  sticky?: boolean;
}

export interface Director {
  /** there are still tries on the lock to be seen, and it is not open yet */
  readonly checking: boolean;
  /** streamed from the worker, in order, possibly before finish() */
  push(events: RunEvent[]): void;
  /** the worker is done; the total number of checks is now known */
  finish(done: RunDone): void;
  /** apply everything that's left at once (final lock state, all prints), then end */
  skip(): void;
  setMode(m: SpeedMode): void;
  /** stop without calling end; clear all timers */
  dispose(): void;
}

type CheckEvent = Extract<RunEvent, { k: "check" }>;
type AlarmEvent = Extract<RunEvent, { k: "alarm" }>;

/** the lock panel: at most ~20 views a second */
const FRAME_MS = 50;
/** the result beat after a typed check, at 1x (the robot's "type" covers the reach and the keys) */
const RESULT_MS = 350;
/** a check that sets a new best stays on the panel at least this long */
const HOLD_MS = 250;
/** turbo fits the remaining checks into this many seconds */
const TURBO_BUDGET_S = 8;
/** turbo rate while the number of checks is not known yet */
const TURBO_BLIND_RATE = 12;
const MAX_RATE = 60;
/** at this rate and above the robot no longer types each guess */
const NO_TYPE_RATE = 8;
/** he types this many characters of a long guess: a lock with many rows would keep everyone waiting */
const MOST_TYPED = 40;
/** cosmetic robot calls that always play */
const FREE_MOVES = 12;
/** a camera switch stays this long, so a program that goes from one to the next can be watched */
const SWITCH_MS = 700;

/** seconds one check takes at 1x: 0.35 s reach + 0.12 s per character + 0.35 s result */
const baseSec = (len: number) => 0.7 + 0.12 * len;
const countRight = (right: boolean[]) => right.reduce((n, r) => n + (r ? 1 : 0), 0);

/** what decides where he is and whether he can try the lock */
const ORDERS: ReadonlySet<RobotCall["kind"]> = new Set<RobotCall["kind"]>(["goto", "connect", "disconnect"]);

const ABORT = Symbol("director-abort");

export function createDirector(out: DirectorOutputs, opts: DirectorOptions = {}): Director {
  let mode: SpeedMode = opts.mode ?? "auto";

  const queue: RunEvent[] = [];
  /** the event being played (or the next one) */
  let idx = 0;
  let done: RunDone | null = null;

  /** skip() or dispose() was called, or playback ended: the loop must stop at its next await */
  let stopped = false;
  let skipping = false;
  let disposed = false;
  let ended = false;
  /** a 1x payoff is playing: setMode must not change the rate */
  let payoff = false;

  let checksPlayed = 0;
  let lastLen = 0;
  /** seconds per check in turbo, fixed once done.checks is known */
  let turboPerCheck: number | null = null;
  let moves = 0;
  let switches = 0;
  let skippedMoves = 0;
  let noteShown = false;
  /** index of the last event whose print (out, err or say) has been shown */
  let printedThrough = -1;

  let best = 0;
  /** what the lock shows, or will once `pending` is drawn */
  let shown: LockView | null = null;
  /** the newest view, if it isn't drawn yet */
  let pending: LockView | null = null;
  let opened = false;
  let alarmed = false;
  /** the try that sets off the alarm was already typed by the check before it */
  let alarmTyped = false;

  let rate = NaN;
  /** playback time owed by fast checks, slept in one go once it reaches a frame */
  let debt = 0;

  const timers = new Set<ReturnType<typeof setTimeout>>();
  let abortNow: () => void = () => {};
  const aborted = new Promise<void>((resolve) => {
    abortNow = resolve;
  });
  let wake: (() => void) | null = null;

  // ---- waiting, all of it abortable ----

  async function guard(p: Promise<unknown>): Promise<void> {
    if (stopped) throw ABORT;
    await Promise.race([p, aborted]);
    if (stopped) throw ABORT;
  }

  function sleep(ms: number): Promise<void> {
    if (!(ms > 0)) return guard(Promise.resolve());
    return guard(
      new Promise<void>((resolve) => {
        const t = setTimeout(() => {
          timers.delete(t);
          resolve();
        }, ms);
        timers.add(t);
      }),
    );
  }

  function robot(cmd: RobotCommand): Promise<void> {
    let p: Promise<unknown>;
    try {
      p = Promise.resolve(out.robot(cmd)).catch(() => undefined);
    } catch {
      p = Promise.resolve();
    }
    return guard(p);
  }

  function waitMore(): Promise<void> {
    return guard(
      new Promise<void>((resolve) => {
        wake = resolve;
      }),
    );
  }

  function poke() {
    const w = wake;
    wake = null;
    w?.();
  }

  function clearTimers() {
    for (const t of timers) clearTimeout(t);
    timers.clear();
  }

  // ---- rate, views, pacing ----

  function setRateNow(r: number) {
    if (r === rate) return;
    rate = r;
    out.setRate(r);
    out.osd(r === 1 ? "PLAY" : `FF x${Math.round(r)}`);
  }

  /** the rate for the next check, of `len` characters */
  function ladderRate(len: number): number {
    if (mode === "1x") return 1;
    if (mode === "max") return MAX_RATE;
    const n = checksPlayed + 1;
    if (n <= 3) return 1;
    if (n <= 10) return 3;
    if (!done) return TURBO_BLIND_RATE;
    if (turboPerCheck === null) turboPerCheck = TURBO_BUDGET_S / Math.max(1, done.checks - checksPlayed);
    return Math.max(3, baseSec(len) / turboPerCheck);
  }

  function flushViews() {
    if (pending) out.lock(pending);
    pending = null;
  }

  function showView(v: LockView, now: boolean) {
    shown = pending = v;
    if (now) flushViews();
  }

  /** spend `ms` of playback; tiny amounts add up and are slept once per frame, drawing the newest view first */
  async function pace(ms: number) {
    debt += ms;
    if (debt < FRAME_MS) return;
    const d = debt;
    debt = 0;
    flushViews();
    await sleep(d);
  }

  /** draw now and keep it on screen for `ms` (plus any time owed) */
  async function hold(ms: number) {
    const d = debt + ms;
    debt = 0;
    flushViews();
    await sleep(d);
  }

  /** draw what is pending and pay the time owed, before something that must be seen (a robot move, the end) */
  async function settle() {
    flushViews();
    if (debt > 0) {
      const d = debt;
      debt = 0;
      await sleep(d);
    }
  }

  // ---- reading ahead ----

  /** is the next check-or-alarm after event `at` the alarm? */
  function alarmFollows(at: number): boolean {
    for (let j = at + 1; j < queue.length; j++) {
      const { k } = queue[j];
      if (k === "alarm" || k === "check") return k === "alarm";
    }
    return false;
  }

  function checkView(e: CheckEvent): LockView {
    const kept = opts.sticky ? shown : null;         // what was right before this guess
    const keep = (i: number) => !e.right[i] && !!kept?.right[i];
    return {
      guess: kept ? Array.from(e.guess, (c, i) => (keep(i) ? kept.guess[i] : c)).join("") : e.guess,
      right: kept ? e.right.map((r, i) => r || keep(i)) : e.right,
      tries: e.tries,
      opened: e.opened,
      alarm: false,
    };
  }

  const alarmView = (e: AlarmEvent): LockView =>
    ({ guess: shown?.guess ?? "", right: shown?.right ?? [], tries: e.tries, opened: false, alarm: true });

  function noteSkipped() {
    if (noteShown || skippedMoves === 0) return;
    noteShown = true;
    const n = skippedMoves;
    out.print(`(AlgoBot skipped ${n} ${n === 1 ? "move" : "moves"} to keep up. Press F4 for 1x to watch them all.)`, "sys");
  }

  function finishUp() {
    if (ended || disposed || !done) return;
    ended = true;
    stopped = true;
    clearTimers();
    wake = null;
    out.osd("");
    out.end(done);
  }

  // ---- playing one event ----

  async function playCheck(e: CheckEvent, i: number) {
    const len = Math.min(e.guess.length, MOST_TYPED);
    const opens = e.opened && !opened;
    const view = checkView(e);
    const n = countRight(view.right);
    const isBest = n > best;
    if (isBest) best = n;
    lastLen = len;

    // the payoff: the lock opening, or the check that sets off the alarm, always at 1x
    if (opens || (!e.opened && alarmFollows(i))) {
      checksPlayed++;
      payoff = true;
      setRateNow(1);
      await settle();
      await robot({ kind: "type", length: len });
      showView(view, true);
      if (opens) {
        opened = true;
        out.opened();
        await robot({ kind: "react", mood: "open" });
      } else {
        alarmTyped = true;
        await sleep(RESULT_MS);
      }
      payoff = false;
      return;
    }

    const r = ladderRate(len);
    checksPlayed++;
    setRateNow(r);
    let rest: number;
    if (r < NO_TYPE_RATE) {
      await settle();
      await robot({ kind: "type", length: len });
      showView(view, true);
      rest = RESULT_MS / r;
    } else {
      showView(view, isBest);
      rest = (baseSec(len) * 1000) / r;
    }
    if (isBest && r === 1) await robot({ kind: "react", mood: "best" });
    if (isBest && r > 1) await hold(Math.max(rest, HOLD_MS));
    else await pace(rest);
  }

  async function playAlarm(e: AlarmEvent) {
    payoff = true;
    setRateNow(1);
    await settle();
    if (shown && !alarmTyped) await robot({ kind: "type", length: Math.min(shown.guess.length, MOST_TYPED) });
    showView(alarmView(e), true);
    alarmed = true;
    out.alarm();
    await robot({ kind: "react", mood: "alarm" });
    payoff = false;
  }

  async function playMove(call: RobotCall, i: number) {
    if (ORDERS.has(call.kind)) {                       // never left out: he has to get there, and to the lock
      setRateNow(1);
      await settle();
      await robot(call);
      return;
    }
    moves++;
    if (call.kind === "say") {
      out.print(call.text, "say");
      printedThrough = i;
    }
    let r: number;
    if (moves <= FREE_MOVES) {
      r = mode === "max" ? MAX_RATE : 1;
    } else {
      r = ladderRate(lastLen);
      if (r >= 3) {
        skippedMoves++;
        return;
      }
    }
    setRateNow(r);
    await settle();
    await robot(call);
  }

  async function playCamera(view: string) {
    await settle();
    out.camera(view);
    if (mode !== "max" && ++switches <= FREE_MOVES) await hold(SWITCH_MS);
  }

  async function play(e: RunEvent, i: number): Promise<void> {
    switch (e.k) {
      case "out":
      case "err":
        out.print(e.text, e.k);
        printedThrough = i;
        return;
      case "check":
        return playCheck(e, i);
      case "alarm":
        return playAlarm(e);
      case "robot":
        return playMove(e.call, i);
      case "camera":
        return playCamera(e.view);
    }
  }

  async function loop() {
    try {
      for (;;) {
        if (idx < queue.length) {
          await play(queue[idx], idx);
          idx++;
        } else if (done) {
          break;
        } else {
          await waitMore();
        }
      }
      await settle();
      noteSkipped();
      if (done.status === "error") {
        setRateNow(1);
        await robot({ kind: "react", mood: "error" });
      }
      finishUp();
    } catch (err) {
      if (err === ABORT) return;
      console.error("director:", err);
      skip(); // never leave a run hanging
    }
  }

  // ---- skip: everything left, at once ----

  function applyRest() {
    for (; idx < queue.length; idx++) {
      const e = queue[idx];
      if (e.k === "out" || e.k === "err") {
        if (idx > printedThrough) out.print(e.text, e.k);
      } else if (e.k === "robot") {
        if (e.call.kind === "say" && idx > printedThrough) out.print(e.call.text, "say");
        if (ORDERS.has(e.call.kind)) void out.robot(e.call);     // he still has to walk there
      } else if (e.k === "camera") {
        out.camera(e.view);
      } else if (e.k === "check") {
        showView(checkView(e), e.opened);
        if (e.opened && !opened) {
          opened = true;
          out.opened();
        }
      } else {
        showView(alarmView(e), true);
        if (!alarmed) {
          alarmed = true;
          out.alarm();
        }
      }
    }
    if (!done) return;
    flushViews();
    noteSkipped();
    finishUp();
  }

  function skip() {
    if (stopped) return;
    stopped = true;
    skipping = true;
    abortNow();
    clearTimers();
    wake = null;
    debt = 0;
    out.osd("SKIP");
    applyRest();
  }

  void loop();

  const tries = (e: RunEvent) => e.k === "check" || e.k === "alarm";

  return {
    get checking() {
      return !ended && !disposed && !opened && !alarmed && (queue.slice(idx).some(tries) || (!done && queue.some(tries)));
    },
    push(events: RunEvent[]) {
      if (ended || disposed) return;
      for (const e of events) queue.push(e);
      if (skipping) applyRest();
      else poke();
    },
    finish(d: RunDone) {
      if (done || ended || disposed) return;
      done = d;
      if (skipping) applyRest();
      else poke();
    },
    skip,
    setMode(m: SpeedMode) {
      mode = m;
      if (stopped || payoff || Number.isNaN(rate)) return;
      if (m === "1x") setRateNow(1);
      else if (m === "max") setRateNow(MAX_RATE);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopped = true;
      abortNow();
      clearTimers();
      wake = null;
    },
  };
}
