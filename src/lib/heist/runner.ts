/*
 * Main-thread side of the Python runtime: one worker for the page, a queue of one run,
 * a 15 s watchdog, and stop(). A cross-origin isolated page interrupts Python through a shared
 * byte and keeps the worker; otherwise, or if Python doesn't answer, the worker is terminated and
 * a new one started, which loads the whole runtime again.
 */
import type { FromWorker, RunDone, RunError, RunEvent, RunSpec, ToWorker } from "./protocol";

export type RunnerPhase = "loading" | "ready" | "failed";
export interface RunnerStatus {
  phase: RunnerPhase;
  detail?: string;
}
export interface RunHandlers {
  events(e: RunEvent[]): void;
  done(d: RunDone): void;
}

const WATCHDOG_MS = 15_000;
/** how long an interrupted run has to end before the worker is replaced (C code can't be interrupted) */
const STOP_MS = 1000;
/** the interrupt is written again this often: Python can lose one (at the recursion limit) */
const RESEND_MS = 20;
const SIGINT = 2;

interface CurrentRun {
  id: number;
  h: RunHandlers;
  code: string;
  spec: RunSpec;
  /** sent to the worker (else still waiting for it to be ready) */
  posted: boolean;
  t0: number;
  checks: number;
  timer: ReturnType<typeof setTimeout> | null;
}

let worker: Worker | null = null;
let wasReady = false;
let status: RunnerStatus = { phase: "loading" };
const listeners = new Set<(s: RunnerStatus) => void>();
let nextId = 0;
let current: CurrentRun | null = null;
/** shared with the worker; null when the page can't share memory */
let interrupt: Uint8Array | null = null;
/** an interrupted run the worker hasn't reported done yet; the next run waits for it */
let stopping: { id: number; resend: ReturnType<typeof setInterval>; giveUp: ReturnType<typeof setTimeout> } | null = null;

function setStatus(s: RunnerStatus) {
  status = s;
  for (const cb of listeners) cb(s);
}

function spawn() {
  setStatus({ phase: "loading" });
  wasReady = false;
  interrupt = globalThis.crossOriginIsolated && typeof SharedArrayBuffer === "function" ? new Uint8Array(new SharedArrayBuffer(1)) : null;
  const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker = w;
  w.onmessage = (e: MessageEvent<FromWorker>) => {
    if (w === worker) route(e.data);
  };
  w.onerror = (e: ErrorEvent) => {
    if (w !== worker) return;
    e.preventDefault();
    crashed(e.message || "AlgoBot's brain didn't start.");
  };
}

function kill() {
  settle();
  worker?.terminate();
  worker = null;
}

function restart() {
  kill();
  spawn();
}

/** The interrupted run is over (or its worker is gone): stop writing the interrupt. */
function settle() {
  if (!stopping) return;
  clearInterval(stopping.resend);
  clearTimeout(stopping.giveUp);
  stopping = null;
}

/** Ends the run that is inside the worker: interrupts Python, or else replaces the worker. */
function abort(id: number) {
  const buf = interrupt;
  if (!buf) return restart();
  const raise = () => { buf[0] = SIGINT; };
  raise();
  stopping = { id, resend: setInterval(raise, RESEND_MS), giveUp: setTimeout(restart, STOP_MS) };
}

/** The worker died or failed to load. */
function crashed(detail: string) {
  // the run that broke it was already stopped: just replace the worker, a queued run waits for that
  if (stopping) return restart();
  const ran = wasReady;
  const c = current;
  if (c) {
    finish(c, {
      status: "error",
      checks: c.checks,
      ms: c.posted ? Math.round(performance.now() - c.t0) : 0,
      error: c.posted
        ? { type: "WorkerError", message: "AlgoBot's brain crashed. Press F5 to try again.", line: null }
        : { type: "LoadError", message: `AlgoBot's brain didn't start (${detail}). Press F5 to try again.`, line: null },
    });
  }
  kill();
  setStatus({ phase: "failed", detail });
  // a worker that once worked gets a fresh start; one that never loaded waits for the next run()
  if (ran) spawn();
}

function route(m: FromWorker) {
  if (m.type === "status") {
    if (m.phase === "ready") {
      wasReady = true;
      setStatus({ phase: "ready" });
      send();
    } else if (m.phase === "failed") {
      crashed(m.detail ?? "failed");
    } else {
      setStatus({ phase: m.phase, detail: m.detail });
    }
    return;
  }
  if (stopping && m.type === "done" && m.runId === stopping.id) {
    // InternalError: Python itself broke, so the next run needs a new worker
    if (m.error?.type === "InternalError") return restart();
    settle();
    return send();
  }
  const c = current;
  if (!c || m.runId !== c.id) return;
  if (m.type === "events") {
    for (const e of m.events) if (e.k === "check") c.checks++;
    c.h.events(m.events);
  } else {
    const { type: _t, runId: _r, ...d } = m;
    finish(c, d);
  }
}

function finish(c: CurrentRun, d: RunDone) {
  if (c.timer) clearTimeout(c.timer);
  if (current === c) current = null;
  c.h.done(d);
}

function send() {
  const c = current;
  if (!c || c.posted || stopping || !worker || status.phase !== "ready") return;
  if (interrupt) interrupt[0] = 0; // a Stop that came too late must not end this run
  const msg: ToWorker = { type: "run", runId: c.id, code: c.code, spec: c.spec, interrupt };
  worker.postMessage(msg);
  c.posted = true;
  c.t0 = performance.now();
  c.timer = setTimeout(() => {
    if (current === c) halt({ type: "Timeout", message: "Stopped: the program ran for 15 seconds without finishing.", line: null });
  }, WATCHDOG_MS);
}

function halt(error?: RunError) {
  const c = current;
  current = null;
  if (c?.timer) clearTimeout(c.timer);
  // only a run that is inside the worker needs stopping; a queued one is just dropped
  if (c?.posted) abort(c.id);
  if (c) {
    const d: RunDone = { status: "stopped", checks: c.checks, ms: c.posted ? Math.round(performance.now() - c.t0) : 0 };
    if (error) d.error = error;
    c.h.done(d);
  }
}

/** Start loading Python in the background. Safe to call often; does nothing on the server. */
export function warmUp(): void {
  if (typeof window === "undefined" || worker) return;
  spawn();
}

/** Calls cb now with the current status, then on every change. Returns an unsubscribe function. */
export function onStatus(cb: (s: { phase: "loading" | "ready" | "failed"; detail?: string }) => void): () => void {
  listeners.add(cb);
  cb(status);
  return () => {
    listeners.delete(cb);
  };
}

/**
 * Runs a program. If Python is still loading, the run waits. A new run replaces the old one:
 * the old handlers get nothing more, and if the old run is still going it is stopped first.
 */
export function run(code: string, spec: RunSpec, h: RunHandlers): void {
  if (typeof window === "undefined") return;
  const old = current;
  if (old) {
    current = null;
    if (old.timer) clearTimeout(old.timer);
    // still running in the worker (a finished run would have cleared `current`)
    if (old.posted) abort(old.id);
  }
  if (!worker) spawn();
  current = { id: ++nextId, h, code, spec, posted: false, t0: 0, checks: 0, timer: null };
  send();
}

/**
 * Stops the current run: reports "stopped" at once, then ends it in the worker (abort).
 * With no run going it does nothing.
 */
export function stop(): void {
  halt();
}
