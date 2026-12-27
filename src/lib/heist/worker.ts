/// <reference lib="webworker" />
/*
 * Module worker: loads Pyodide, holds the secrets, runs the student's code, streams events.
 * The code runs synchronously, so no message gets in during a run. Stop reaches it through a shared
 * byte, which needs a cross-origin isolated page (next.config.ts). Without one, as in plain http,
 * the page replaces the worker (runner.ts). No crypto.subtle, which plain http doesn't have either.
 */
import type { PyodideAPI } from "pyodide";
import { PYODIDE_BASE } from "@/lib/assets";
import type { FromWorker, RunDone, RunError, RunEvent, ToWorker } from "./protocol";
import { createHeistRun, PRELUDE, type HeistApi, type HeistRun } from "./prelude";

const BASE = PYODIDE_BASE;
const BATCH_MS = 50;
const BATCH_MAX = 200;
const MAX_LINES = 1000;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (m: FromWorker) => scope.postMessage(m);

// ---------------------------------------------------------------- event batching

let runId = 0;
let batch: RunEvent[] = [];
let lastFlush = 0;

function emit(e: RunEvent) {
  batch.push(e);
  if (batch.length >= BATCH_MAX || performance.now() - lastFlush >= BATCH_MS) flush();
}

function flush() {
  if (batch.length) post({ type: "events", runId, events: batch });
  batch = [];
  lastFlush = performance.now();
}

// ---------------------------------------------------------------- stdout / stderr

function stream(k: "out" | "err") {
  let dec = new TextDecoder();
  let lines = 0;
  let hidden = 0;
  let dropped = false;
  const push = (text: string) => {
    if (!text) return;
    if (dropped) {
      for (const ch of text) if (ch === "\n") hidden++;
      return;
    }
    let i = 0;
    while (lines < MAX_LINES) {
      const nl = text.indexOf("\n", i);
      if (nl < 0) { i = text.length; break; }
      lines++;
      i = nl + 1;
    }
    if (i < text.length && lines >= MAX_LINES) {
      if (i > 0) emit({ k, text: text.slice(0, i) });
      dropped = true;
      push(text.slice(i));
      return;
    }
    emit({ k, text });
  };
  return {
    write(buf: Uint8Array) {
      push(dec.decode(buf, { stream: true }));
      return buf.length;
    },
    reset() {
      dec = new TextDecoder();
      lines = 0;
      hidden = 0;
      dropped = false;
    },
    end() {
      const rest = dec.decode();
      if (rest) push(rest);
      if (dropped) {
        dropped = false;
        emit({ k, text: `(AlgoBot's printer ran out of paper: ${hidden} more lines hidden)\n` });
      }
    },
  };
}

const out = stream("out");
const err = stream("err");

// ---------------------------------------------------------------- the _heist module

// The current run's closure. Secrets and try counters exist only inside it.
let current: HeistRun | null = null;
const heist: HeistApi = {
  info: () => current!.api.info(),
  check: (guess) => (current ? current.api.check(guess) : "len"),
  tries: () => (current ? current.api.tries() : 0),
  robot: (kind, arg) => current?.api.robot(kind, arg),
  camera: view => current?.api.camera(view),
};

// ---------------------------------------------------------------- loading

type RunStudent = (code: string, file: string) => string;

const ready: Promise<{ py: PyodideAPI; runStudent: RunStudent }> = (async () => {
  post({ type: "status", phase: "loading" });
  // Turbopack starts bundled workers as classic workers (it loads its chunks with importScripts),
  // even with { type: "module" }. Pyodide 314 refuses classic workers, but all it needs is dynamic
  // import(), which classic workers have. So importScripts is hidden while Pyodide loads.
  const scope = globalThis as { importScripts?: unknown };
  const hadOwn = Object.hasOwn(scope, "importScripts");
  const saved = scope.importScripts;
  scope.importScripts = undefined;
  try {
    const mod = (await import(/* turbopackIgnore: true */ /* webpackIgnore: true */ BASE + "pyodide.mjs")) as {
      loadPyodide(opts: { indexURL: string }): Promise<PyodideAPI>;
    };
    const py = await mod.loadPyodide({ indexURL: BASE }).finally(() => {
      if (hadOwn) scope.importScripts = saved;
      else delete scope.importScripts;
    });
    py.setStdout({ write: out.write });
    py.setStderr({ write: err.write });
    py.registerJsModule("_heist", heist);
    py.runPython(PRELUDE);
    const runStudent = py.globals.get("run_student") as RunStudent;
    post({ type: "status", phase: "ready" });
    return { py, runStudent };
  } catch (e) {
    post({ type: "status", phase: "failed", detail: e instanceof Error ? e.message : String(e) });
    throw e;
  }
})();
ready.catch(() => {});

// ---------------------------------------------------------------- running

interface PyResult extends RunError {
  kind: "error" | "alarm" | "steps" | "stopped";
}

scope.onmessage = async (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  if (msg?.type !== "run") return;

  let py: PyodideAPI, runStudent: RunStudent;
  try {
    ({ py, runStudent } = await ready);
  } catch (e) {
    post({ type: "done", runId: msg.runId, status: "error", checks: 0, ms: 0,
      error: { type: "LoadError", message: "AlgoBot's brain didn't start: " + (e instanceof Error ? e.message : String(e)), line: null } });
    return;
  }

  runId = msg.runId;
  batch = [];
  lastFlush = performance.now();
  out.reset();
  err.reset();
  // Pyodide turns what the page writes here into SIGINT (prelude.ts)
  if (msg.interrupt) py.setInterruptBuffer(msg.interrupt);
  const t0 = performance.now();

  let res: PyResult | null = null;
  let crashed = false;
  try {
    current = createHeistRun(msg.spec, emit);
    const raw = runStudent(msg.code, msg.spec.file);
    res = raw ? (JSON.parse(raw) as PyResult) : null;
  } catch (e) {
    crashed = true;
    const message = e instanceof Error ? e.message : String(e);
    res = { type: "InternalError", message, line: null, kind: "error" };
    emit({ k: "err", text: `AlgoBot's brain hiccuped: ${message}\n` });
  }
  out.end();
  err.end();

  const o = current?.outcome() ?? { opened: false, dead: false, checks: 0 };
  current = null;
  const stopped = res?.kind === "stopped";
  const done: RunDone = {
    status: stopped ? "stopped" : o.opened ? "opened" : o.dead ? "alarm" : res?.kind === "steps" ? "steps" : res ? "error" : "shut",
    checks: o.checks,
    ms: Math.round(performance.now() - t0),
  };
  if (res && !stopped) done.error = { type: res.type, message: res.message, line: res.line };
  flush();
  post({ type: "done", runId, ...done });

  // Python itself broke (not a Python exception): ask the page for a fresh worker
  if (crashed) post({ type: "status", phase: "failed", detail: "crashed" });
};
