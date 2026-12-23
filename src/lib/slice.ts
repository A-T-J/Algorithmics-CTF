/*
 * Long jobs cut into slices, so the page keeps answering keys and drawing frames while a 3D view
 * is built in the background. A job is a generator: `yield` marks a place it may pause, and a
 * yielded promise (a texture, a shader compile) is waited for.
 */

type Scheduler = { yield?: () => Promise<void> };

/** Give the browser a turn (input, rendering), then carry on as soon as possible. */
export function yieldToMain(): Promise<void> {
  const s = (globalThis as { scheduler?: Scheduler }).scheduler;
  if (s?.yield) return s.yield();
  return new Promise(resolve => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => resolve();
    ch.port2.postMessage(null);
  });
}

/** Thrown out of drain() when the job is cancelled. */
export const CANCELLED = Symbol("cancelled");

/**
 * Run `job` in slices of about `budget` ms (a function: asked again at every slice, so a job can speed
 * up when its view comes on screen). `cancelled` is asked between slices: once it says yes, the job is
 * ended (its finally blocks run) and drain rejects with CANCELLED.
 */
export async function drain<T>(job: Generator<unknown, T, unknown>, budget: number | (() => number) = 10, cancelled = () => false): Promise<T> {
  const limit = typeof budget === "function" ? budget : () => budget;
  let start = performance.now();
  let sent: unknown;
  for (;;) {
    const step = job.next(sent);
    sent = undefined;
    if (step.done) return step.value;
    if (step.value instanceof Promise) {
      sent = await step.value;
      start = performance.now();
    } else if (performance.now() - start > limit()) {
      await yieldToMain();
      start = performance.now();
    }
    if (cancelled()) {
      job.return(undefined as T);
      throw CANCELLED;
    }
  }
}

/** Run `fn` when the page is idle (or after `timeout` ms at the latest); returns a cancel function. */
export function whenIdle(fn: () => void, timeout = 2000): () => void {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(fn, { timeout });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(fn, 200);
  return () => clearTimeout(id);
}
