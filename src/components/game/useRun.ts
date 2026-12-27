"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { MonitorHandle } from "@/lib/game/monitor";
import { lockSounds } from "@/lib/game/sounds";
import { createDirector, type Director, type LockView, type SpeedMode } from "@/lib/heist/director";
import { errorText } from "@/lib/api";
import { hintFor } from "@/lib/heist/hints";
import type { RunDone, RunEvent, RunSpec } from "@/lib/heist/protocol";
import * as runner from "@/lib/heist/runner";

export type Kind = "out" | "err" | "say" | "sys" | "cmd";
export interface Line { text: string; kind: Kind }
/** waiting: for the server, or a turn with AlgoBot. running: Python is still going. replaying: it is done, and AlgoBot is still playing it back. */
export type Phase = "idle" | "waiting" | "running" | "replaying";

const MAX_LINES = 1500;
/** errors that come from the runner and not from Python, so no traceback has told the student yet */
const OURS = new Set(["LoadError", "WorkerError", "Timeout"]);
/** what an alarm did to the team; `stays`: AlgoBot was at the first lock, connected */
export const shutAgain = (stays: boolean) => `The alarm shut every lock${stays ? "" : ", and AlgoBot is back in room1"}.\n`;

/**
 * One press of Run, start to finish. Python runs the program at full speed (heist/runner.ts), then the
 * director plays it back on the output, the lock and AlgoBot (heist/director.ts). `monitor` holds the
 * cameras once they are on; without them the program still runs and the lock still moves.
 */
export function useRun(monitor: RefObject<MonitorHandle | null>) {
  const [lines, setLines] = useState<Line[]>([]);
  const [view, setView] = useState<LockView | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [open, setOpen] = useState(false);
  const [osd, setOsd] = useState("");
  const [say, setSay] = useState("");
  const [python, setPython] = useState<runner.RunnerPhase>("loading");

  const director = useRef<Director | null>(null);
  const runId = useRef(0);
  const sayTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** the program opened the lock, but the playback may not have got there yet */
  const won = useRef<(() => void) | null>(null);
  /** or it set off the alarm */
  const lost = useRef<RunDone | null>(null);
  /** tells whoever started the run that it is over; once */
  const over = useRef<((done: RunDone | null) => void) | null>(null);

  useEffect(() => {
    const off = runner.onStatus(s => setPython(s.phase));
    const runs = runId, timer = sayTimer;           // the same ref objects for the whole life of the page
    return () => { off(); director.current?.dispose(); runs.current++; clearTimeout(timer.current); };
  }, []);

  function print(text: string, kind: Kind = "sys") {
    setLines(ls => {
      const last = ls[ls.length - 1];
      const next = last && last.kind === kind && kind !== "cmd" ? [...ls.slice(0, -1), { text: last.text + text, kind }] : [...ls, { text, kind }];
      return next.length > MAX_LINES ? next.slice(-MAX_LINES) : next;
    });
  }

  function ended(done: RunDone | null) {
    const cb = over.current;
    over.current = null;
    cb?.(done);
  }

  /** Throw away the current run (another room, other settings, or a new run). A lock it opened stays opened, and an alarm it set off goes off. */
  function abandon() {
    runId.current++;
    director.current?.dispose();
    director.current = null;
    if (phase === "running") runner.stop();
    won.current?.();
    won.current = null;
    const alarm = lost.current;
    lost.current = null;
    ended(alarm);
    monitor.current?.robot.clear();
    monitor.current?.robot.setRate(1);               // it may have been fast-forwarding
    monitor.current?.alarm(false);
    setPhase("idle");
    setOpen(false);
    setView(null);
    setOsd("");
    setSay("");
  }

  function summary(spec: RunSpec, done: RunDone, next?: string) {
    const tries = `${done.checks} ${done.checks === 1 ? "try" : "tries"}`;
    if (done.error && OURS.has(done.error.type)) print(`${done.error.message}\n`);
    else if (done.status === "opened") print(`DOOR OPEN in ${tries}.\n${next ? `${next}\n` : ""}`);
    // past the first room, the alarm sends the whole team back there: the page says so
    else if (done.status === "alarm" && (spec.room ?? "room1") === "room1") print(`${spec.lock?.secret.kind === "random" ? "The code changes on every Run, so press" : "Press"} F5 to try again.\n`);
    else if (done.status === "shut") print(done.checks ? `The program ended after ${tries}, and the lock is still shut.\n` : "The program ended. AlgoBot didn't try the lock.\n");
    else if (done.status === "stopped") print("Stopped.\n");
    const hint = done.error && hintFor(done.error);
    if (hint) print(`hint: ${hint}\n`);
  }

  return {
    lines, view, phase, osd, say, python,
    /** this run has opened the last lock, and the playback has shown it */
    open,
    print,

    /** Runs a program, or stops it if Python is still going. `given`: a function is asked once the last run is out of the
     *  way (AlgoBot may have been on his way somewhere), and may take a while: `live` says if anyone still waits for it.
     *  `onOpen`: it opened the last lock (once a run at most), with what it had done by then. `onEnd`: always once, null
     *  if it was thrown away (but not if it set off the alarm: that counts, seen or not). `onCamera`: it picked what the screen shows (RunSpec.cameras). */
    run(program: string, given: RunSpec | ((live: () => boolean) => RunSpec | Promise<RunSpec>), { file, mode, next, onOpen, onEnd, onCamera }: {
      file?: string; mode?: SpeedMode; next?: string; onOpen?: (events: RunEvent[]) => void;
      onEnd?: (done: RunDone | null, events: RunEvent[]) => void; onCamera?: (view: string) => void;
    } = {}) {
      if (phase === "running") { runner.stop(); return; }
      if (phase === "waiting") { abandon(); print("Stopped.\n"); return; }
      abandon();
      const id = runId.current;
      const live = () => id === runId.current;
      const did: RunEvent[] = [];
      over.current = done => onEnd?.(done, did);
      if (typeof given !== "function") return begin(given);
      const asked = given(live);
      if (!(asked instanceof Promise)) return begin(asked);
      print(`$ python ${file ?? ""}\n`, "cmd");
      setPhase("waiting");
      asked.then(spec => { if (live()) begin(spec, true); }, e => {
        if (!live()) return;
        setPhase("idle");
        ended(null);
        print(`${errorText(e)}\n`, "err");
      });

      function begin(spec: RunSpec, named = false) {
        let told = false;
        const hear = lockSounds(spec.lock?.rows ?? 1, spec.sticky);
        const opened = () => { if (!told) { told = true; onOpen?.(did); } };
        if (!named) print(`$ python ${spec.file}\n`, "cmd");
        setPhase("running");

        const d = createDirector({
          print: (text, kind) => {
            if (!live()) return;
            if (kind === "say") {
              print(`AlgoBot: ${text}\n`, "say");
              setSay(text);
              clearTimeout(sayTimer.current);
              sayTimer.current = setTimeout(() => setSay(""), 1200 + 50 * text.length);
            } else print(kind === "sys" ? `${text}\n` : text, kind);
          },
          lock: v => { if (live()) { setView(v); hear(v); } },
          robot: cmd => (live() && monitor.current ? monitor.current.robot.play(cmd) : Promise.resolve()),
          setRate: r => monitor.current?.robot.setRate(r),
          camera: view => { if (live()) onCamera?.(view); },
          osd: label => { if (live()) setOsd(label); },
          opened: () => { if (live()) { setOpen(true); opened(); } },
          alarm: () => { if (live()) monitor.current?.alarm(true); },
          end: done => {
            if (!live()) return;
            won.current = lost.current = null;
            setPhase("idle");
            setOsd("");
            monitor.current?.robot.setRate(1);
            summary(spec, done, next);
            ended(done);
          },
        }, { mode, sticky: spec.sticky });
        director.current = d;

        runner.run(program, spec, {
          events: e => { if (!live()) return; did.push(...e); d.push(e); },
          done: done => {
            if (!live()) return;
            if (done.status === "opened") won.current = opened;
            if (done.status === "alarm") lost.current = done;
            setPhase(p => (p === "running" ? "replaying" : p));
            d.finish(done);
          },
        });
      }
    },

    /** A teammate disconnected AlgoBot. A program that was still trying codes breaks there: what it had left to show, an
     *  open door too, never happened. */
    disconnected(by: string) {
      const who = `${by} disconnected AlgoBot from the lock`;
      if (phase === "idle" || !director.current?.checking) { print(`${who}.\n`); return; }
      won.current = lost.current = null;
      abandon();
      setView(view);                                 // the tries it did have
      print(`Your program stopped: ${who}.\n`, "err");
      print("hint: To go on, connect him again: algobot.connect_to_lock()\n");
    },

    /** The alarm shut the locks: a teammate set it off, or this player by hand (no `by`). A program of theirs breaks there,
     *  unless AlgoBot `stays` at the lock it is trying. If it was their program's own alarm, onEnd is where they hear it. */
    alarmed(by: string | undefined, stays: boolean) {
      const going = !!over.current && !!director.current, who = by ?? "you";
      if (!by && !going) return;
      if (going && !stays) {
        won.current = lost.current = null;
        abandon();
        setView(view);                               // the tries it did have
        print(`Your program stopped: ${who} set off the alarm.\n`, "err");
      } else print(`${by ?? "You"} set off the alarm.\n`);
      print(shutAgain(stays));
    },

    /** Jump to the end of the playback. */
    skip: () => director.current?.skip(),
    setMode: (m: SpeedMode) => director.current?.setMode(m),

    /** Another room: nothing left of the last run. */
    reset() {
      abandon();
      setLines([]);
    },
  };
}
