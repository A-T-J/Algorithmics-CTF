/*
 * Main-thread side of the Python runtime: one worker for the page, a queue of one run,
 * a 15 s watchdog, and stop() = terminate + respawn (the only way without SharedArrayBuffer).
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

function setStatus(s: RunnerStatus) {
  status = s;
  for (const cb of listeners) cb(s);
}

function spawn() {
  setStatus({ phase: "loading" });
  wasReady = false;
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
  worker?.terminate();
  worker = null;
}

/** The worker died or failed to load. */
function crashed(detail: string) {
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
  if (!c || c.posted || !worker || status.phase !== "ready") return;
  const msg: ToWorker = { type: "run", runId: c.id, code: c.code, spec: c.spec };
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
  // only a run that is inside the worker needs the worker killed; a queued one is just dropped
  if (c?.posted) {
    kill();
    spawn();
  }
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
 * the old handlers get nothing more, and if the old run is still going the worker is restarted.
 */
export function run(code: string, spec: RunSpec, h: RunHandlers): void {
  if (typeof window === "undefined") return;
  const old = current;
  if (old) {
    current = null;
    if (old.timer) clearTimeout(old.timer);
    if (old.posted) {
      // still running in the worker (a finished run would have cleared `current`)
      kill();
      spawn();
    }
  }
  if (!worker) spawn();
  current = { id: ++nextId, h, code, spec, posted: false, t0: 0, checks: 0, timer: null };
  send();
}

/**
 * Stops the current run at once: terminates the worker, reports "stopped", and starts a new one.
 * With no run going it does nothing (no need to reload Python).
 */
export function stop(): void {
  halt();
}
