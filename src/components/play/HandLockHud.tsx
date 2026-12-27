"use client";

import { useEffect, useRef, useState } from "react";
import KeyBar from "@/components/crt/KeyBar";
import Panel from "@/components/crt/Panel";
import { layout, LockList, Tally } from "@/components/game/LockPanel";
import type { LockView } from "@/lib/heist/director";
import type { HandLock } from "@/lib/heist/handLock";
import type { LockSpec, RunSpec } from "@/lib/heist/protocol";

/** how long OPEN and the alarm stay up, and how long a key that did nothing blinks, in ms */
const OPEN_MS = 1200, ALARM_MS = 1800, MISS_MS = 200;
/** of the window's height: all this may cover, so the keypad stays clear above it; and how much of that is not the lock, in px */
const SHARE = 0.58, AROUND = 200;
const START = "Type your guess.", FILL = "Fill every box first.";

interface Entry {
  /** one character or "" for each, row after row */
  text: string[];
  /** not typed over since the last check */
  checked: boolean[];
  cursor: number;
  /** the last guess that was checked */
  view: LockView | null;
  /** "done": it is open, only Esc is left */
  phase: "typing" | "open" | "alarm" | "done";
  /** the line under the lock, and what a screen reader hears */
  note: string;
  said: string;
}

const blank = (total: number): Entry =>
  ({ text: Array<string>(total).fill(""), checked: Array<boolean>(total).fill(false), cursor: 0, view: null, phase: "typing", note: START, said: "" });

/** The empty lock left by an alarm. A code the host wrote stays what it was, so don't say it changed. */
function reset(total: number, lock: LockSpec): Entry {
  const note = lock.secret.kind === "pool" && lock.secret.pool.length === 1 ? "The lock has reset." : "The code has changed.";
  return { ...blank(total), note, said: note };
}

/** Back at a lock: the last guess is still on it. */
function resume(view: LockView | null, total: number, lock: LockSpec): Entry {
  if (!view) return blank(total);
  if (view.alarm) return reset(total, lock);
  const text = Array.from(view.guess);
  return { ...blank(total), text, checked: text.map(() => true), cursor: Math.max(0, view.right.indexOf(false)), view, phase: view.opened ? "done" : "typing", note: "" };
}

const isRight = (e: Entry, i: number) => e.checked[i] && !!e.view?.right[i];
/** the keypad's key for what they typed: with only capitals on it small letters count too, and the other way round */
const keyFor = (ch: string, alphabet: string) => [ch, ch.toUpperCase(), ch.toLowerCase()].find(c => c.length === 1 && alphabet.includes(c));

/* How long they have been at each lock, from their first key until it opens. Kept while they step away. */
const clocks = new WeakMap<HandLock, { ms: number; since: number | null }>();
function clockOf(lock: HandLock) {
  let clock = clocks.get(lock);
  if (!clock) clocks.set(lock, (clock = { ms: 0, since: null }));
  return clock;
}
const start = (lock: HandLock) => { clockOf(lock).since ??= performance.now(); };
const spent = (lock: HandLock) => { const { ms, since } = clockOf(lock); return ms + (since == null ? 0 : performance.now() - since); };
const stop = (lock: HandLock) => Object.assign(clockOf(lock), { ms: spent(lock), since: null });
const time = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

const lockHeight = () => Math.max(140, Math.round((globalThis.innerHeight ?? 768) * SHARE) - AROUND);

/**
 * Trying a lock by hand: the camera is at the keypad, and this is drawn under it. The lock is the same list the
 * camera view on the PC shows, typed one character at a time. What was right stays, so only the rest is typed again.
 * It takes the whole keyboard while it is up (Ctrl, Alt and F keys aside). Give it a key for each lock.
 */
export default function HandLockHud(props: {
  /** like "Front door" */
  name: string;
  brief: string;
  spec: RunSpec;
  lock: HandLock;
  /** a key went down on the keypad: a character, "\n" for Enter, "\b" for Backspace */
  onPress(ch: string): void;
  /** what the keypad's own display shows: the row being typed, and which of its characters are right */
  onText(text: string, right?: boolean[]): void;
  /** this guess opened it */
  onOpen(): void;
  /** too many tries */
  onAlarm(): void;
  /** Esc */
  onLeave(): void;
}) {
  const { name, brief, spec, lock, onPress } = props;
  const { rows, length, alphabet } = spec.lock!, total = rows * length;

  const [entry, setEntry] = useState(() => resume(lock.view, total, spec.lock!));
  const now = useRef(entry);                       // keys can come faster than renders: handlers read this
  const commit = (next: Entry) => { now.current = next; setEntry(next); };
  const [miss, setMiss] = useState(false);
  const [ms, setMs] = useState(() => spent(lock));
  const [height, setHeight] = useState(lockHeight);
  const field = useRef<HTMLInputElement>(null);
  const down = useRef(new Set<string>());          // keys pressed since they got here

  function type(ch: string) {
    const e = now.current;
    if (e.phase !== "typing") return;
    start(lock);
    const key = keyFor(ch, alphabet);
    if (!key) { setMiss(true); return; }
    onPress(key);
    const text = e.text.with(e.cursor, key), checked = e.checked.with(e.cursor, false);
    let next = e.cursor + 1;
    while (next < total && isRight(e, next)) next++;
    commit({ ...e, text, checked, cursor: next < total ? next : e.cursor, note: "" });
  }

  function erase() {
    const e = now.current;
    if (e.phase !== "typing") return;
    start(lock);
    onPress("\b");
    let at = e.cursor;
    if (!e.text[at] || e.checked[at]) {            // nothing typed under the cursor: empty the one before
      let before = at - 1;
      while (before >= 0 && isRight(e, before)) before--;
      if (before >= 0) at = before;
    }
    commit({ ...e, text: e.text.with(at, ""), checked: e.checked.with(at, false), cursor: at, note: "" });
  }

  function move(to: number) {
    const e = now.current;
    if (e.phase === "typing" && to >= 0 && to < total) commit({ ...e, cursor: to, note: "" });
  }

  function enter() {
    const e = now.current;
    if (e.phase !== "typing") return;
    start(lock);
    onPress("\n");
    const gap = e.text.indexOf("");
    if (gap >= 0) { setMiss(true); commit({ ...e, cursor: gap, note: FILL, said: FILL }); return; }
    const view = lock.check(e.text.join(""));
    // the try that sets off the alarm is not looked at
    if (view.alarm) { commit({ ...e, checked: e.checked.map(() => false), view, phase: "alarm", note: "", said: "Alarm. Too many tries." }); return; }
    if (view.opened) setMs(stop(lock).ms);
    // taken from the lock: where right characters stay lit, it is not quite what was typed
    const text = Array.from(view.guess), wrong = view.right.indexOf(false);
    const said = `${view.right.filter(Boolean).length} of ${total} right. Try ${view.tries}.${view.opened ? " Open." : ""}`;
    commit({ text, checked: text.map(() => true), cursor: wrong < 0 ? e.cursor : wrong, view, phase: view.opened ? "open" : "typing", note: "", said });
  }

  function leave() {
    const { phase } = now.current;
    if (phase === "typing" || phase === "done") props.onLeave();
  }

  /** OPEN or the alarm has been up long enough */
  function settle() {
    if (now.current.phase === "open") {
      commit({ ...now.current, phase: "done" });
      props.onOpen();
    } else {
      props.onAlarm();
      commit(reset(total, spec.lock!));
    }
  }

  function onKey(event: KeyboardEvent) {
    const { key, code, repeat } = event;
    // browser shortcuts stay, but not AltGr: a French keyboard types # { [ @ with it
    if (event.metaKey || ((event.ctrlKey || event.altKey) && !event.getModifierState("AltGraph")) || /^F\d+$/.test(key)) return;
    event.stopImmediatePropagation();              // no walking, no E, while they are at the keypad
    if (!repeat) down.current.add(code);
    else if (!down.current.has(code)) { event.preventDefault(); return; }      // the E still held from walking up would type itself
    const e = now.current;
    if ((key.length === 1 || key === "Dead") && e.phase === "typing") {
      field.current?.focus({ preventScroll: true });   // the hidden field takes it from here, so ^ ~ ` typed with two keys work
      return;
    }
    const row = e.cursor - (e.cursor % length), step = rows > 1 ? length : layout(rows, length)[0];
    const to: Record<string, number> = {
      ArrowLeft: e.cursor - 1, ArrowRight: e.cursor + 1, ArrowUp: e.cursor - step, ArrowDown: e.cursor + step, Home: row, End: row + length - 1,
    };
    if (!(key in to) && !["Backspace", "Enter", "Escape", "Tab"].includes(key) && key.length !== 1) return;
    event.preventDefault();
    if (key in to) move(to[key]);
    else if (key === "Backspace") erase();
    else if (key === "Enter" && !repeat) enter();
    else if (key === "Escape" && !repeat) leave();
  }

  const latest = useRef({ onKey, settle, onText: props.onText });
  useEffect(() => { latest.current = { onKey, settle, onText: props.onText }; });

  useEffect(() => {
    const listen = (event: KeyboardEvent) => latest.current.onKey(event);
    const resize = () => setHeight(lockHeight());
    addEventListener("keydown", listen, true);     // capture: ahead of everything that walks
    addEventListener("resize", resize);
    return () => {
      removeEventListener("keydown", listen, true);
      removeEventListener("resize", resize);
    };
  }, []);

  useEffect(() => {
    if (clockOf(lock).ms && now.current.phase === "typing") start(lock);        // back at a lock they were typing at
    const tick = setInterval(() => setMs(spent(lock)), 250);
    return () => { clearInterval(tick); stop(lock); };
  }, [lock]);

  useEffect(() => {
    if (entry.phase !== "open" && entry.phase !== "alarm") return;
    const t = setTimeout(() => latest.current.settle(), entry.phase === "open" ? OPEN_MS : ALARM_MS);
    return () => clearTimeout(t);
  }, [entry.phase]);

  useEffect(() => {
    if (!miss) return;
    const t = setTimeout(() => setMiss(false), MISS_MS);
    return () => clearTimeout(t);
  }, [miss]);

  // the keypad on the wall shows the row the cursor is in
  const from = entry.cursor - (entry.cursor % length), shownRow = entry.text.slice(from, from + length);
  const display = shownRow.map(c => (c === " " ? "·" : c || "_")).join("");
  const lit = shownRow.map((_, i) => (isRight(entry, from + i) ? "1" : "0")).join("");
  useEffect(() => { latest.current.onText(display, Array.from(lit, c => c === "1")); }, [display, lit]);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center pb-2 font-terminal text-[22px] leading-[1.2] text-ph phosphor select-none short:text-[20px]">
      <Panel name={name.toLowerCase()} active className="flex w-[880px] max-w-[calc(100%-16px)] flex-col gap-2 bg-crt/90 px-[2ch] pt-4 pb-2">
        <p className="whitespace-pre-line text-ph-hi">{brief}</p>
        <div className="self-center">
          <LockList rows={rows} length={length} view={entry.view} height={height}
            typing={{ text: entry.text, checked: entry.checked, cursor: entry.phase === "typing" ? entry.cursor : -1, miss }} />
        </div>
        <p className="h-[1.2em] self-center whitespace-pre text-ph-hi">
          {entry.phase === "alarm" ? <span className="motion-safe:animate-[pulse_0.6s_ease-in-out_infinite]">!! ALARM !!</span>
            : entry.view?.opened ? <span className="inverse px-[1ch] shadow-none">OPEN</span>
            : entry.note}
        </p>
        <Tally spec={spec} view={entry.view}>
          <span>time <b className="font-normal text-ph-hi">{time(ms)}</b></span>
        </Tally>
        <div className="pointer-events-auto self-center">
          <KeyBar keys={[{ key: "Enter", label: "Try it", onPress: enter }, { key: "Escape", label: "Step back", onPress: leave }]} />
        </div>

        <p aria-live="polite" className="sr-only">{entry.said}</p>
        <input ref={field} aria-label="Code" tabIndex={-1} autoComplete="off" autoCapitalize="off" spellCheck={false} className="sr-only"
          onInput={event => {
            const input = event.currentTarget, typed = input.value;
            input.value = "";
            for (const ch of typed) type(ch);
          }} />
      </Panel>
    </div>
  );
}
