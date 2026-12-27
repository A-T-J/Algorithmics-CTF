import { useSyncExternalStore } from "react";
import type * as THREE from "three";
import type { LockView } from "@/lib/heist/director";
import { createBodyWatch } from "@/lib/office/body";
import { whenIdle } from "@/lib/slice";
import { createSound, PICKED, PICKED_FIRST, type Sound, type SoundName } from "@/lib/sound";

/*
 * What the game sounds like (lib/sound.ts: PICKED), for everything in it: /play opens it, and until then, and on every
 * other page, all of this does nothing. F7 turns it off and on; that is remembered. Nothing needs to be heard to play.
 */

const MUTED = "algoheist.muted";
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const isMuted = () => localStorage.getItem(MUTED) === "1";

let sound: Sound | null = null, music = false, people = 0;
/** the sounds are asked for once, and not at all while it is off */
let load: (() => void) | null = null, loaded = false;
let lastKey = 0, lastOpen = -Infinity;

/** a browser is silent until the first click or key, and so is a tab nobody looks at */
function settle() {
  const s = sound;
  if (!s) return;
  const off = isMuted();
  s.setMuted(off);
  if (!off) load?.();
  if (off || document.hidden) setTimeout(() => { if (sound === s && (isMuted() || document.hidden)) void s.ctx.suspend().catch(() => {}); }, 250);     // after its fade
  else void s.resume().catch(() => {});
}

export function toggleMute() {
  if (isMuted()) localStorage.removeItem(MUTED); else localStorage.setItem(MUTED, "1");
  settle();
  for (const cb of listeners) cb();
}
export const useMuted = () => useSyncExternalStore(subscribe, isMuted, () => false);

/** The office is on screen: its air, and the player's own steps and chair (`body`: who they walk as). Returns how to close it. */
export function openSounds(body: () => THREE.Object3D | null): () => void {
  const s = createSound(PICKED_FIRST);
  sound = s;
  loaded = false;
  s.fade("people", people, 0);
  let stopWaiting = () => {};
  load = () => {
    load = null;
    // the office first gets its frames
    stopWaiting = whenIdle(() => {
      stopWaiting = () => {};
      loaded = true;
      for (const [name, c] of Object.entries(PICKED) as [SoundName, (typeof PICKED)[SoundName]][]) if (c && (name !== "music" || music) && (name !== "people" || people)) void s.choose(name, c);
    }, 1500);
  };
  const feet = createBodyWatch(body, { step: () => s.play("step"), sit: () => s.play("chair"), rise: () => s.standUp() });
  let frame = requestAnimationFrame(function tick() {
    feet.update(true);
    frame = requestAnimationFrame(tick);
  });
  const wake = () => { if (s.ctx.state !== "running") settle(); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "F7" || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;     // the key bar on the PC may have had it
    e.preventDefault();                              // some browsers ask about moving a cursor through the page
    if (!e.repeat) toggleMute();
  };
  addEventListener("pointerdown", wake);
  addEventListener("keydown", wake);
  addEventListener("keydown", onKey);
  document.addEventListener("visibilitychange", settle);
  settle();
  return () => {
    removeEventListener("pointerdown", wake);
    removeEventListener("keydown", wake);
    removeEventListener("keydown", onKey);
    document.removeEventListener("visibilitychange", settle);
    cancelAnimationFrame(frame);
    stopWaiting();
    if (sound === s) { sound = null; load = null; }
    s.dispose();
  };
}

/** the music: while you play, not over the film */
export function setMusic(on: boolean) {
  music = on;
  if (sound && !load) void sound.choose("music", (on && PICKED.music) || null);
}

/** The film: how many are still at work, 0-1. You hear them type, talk and phone, until the last one is gone. */
export function setPeople(share: number, seconds = 0.6) {
  const s = sound, came = !people && share > 0;
  people = share;
  if (!s) return;
  s.fade("people", share, seconds);
  if (!loaded) return;                               // it will be, if there is anyone by then
  if (came) void s.choose("people", PICKED.people ?? null);
  else if (!share) setTimeout(() => { if (sound === s && !people) void s.choose("people", null); }, seconds * 2000);     // nobody comes back: 20 MB
}

/** ADAM's text breaks up */
export const glitchSound = () => sound?.play("glitch");

/** a key goes down on a keypad, under your finger or AlgoBot's; fast-forwarded, not every one is heard */
export function keySound() {
  const now = performance.now();
  if (now - lastKey < 45) return;
  lastKey = now;
  sound?.play("key");
}

const opens = () => { lastOpen = performance.now(); sound?.play("open"); };
/** A door of the rooms opens. Whoever opened it has heard the lock already; this is for a teammate's. */
export function doorSound() { if (performance.now() - lastOpen > 3000) opens(); }

/** A teammate set off the alarm; your own is one of your lock's answers. */
export const alarmSound = () => sound?.play("alarm");

/**
 * A lock's answers, one after the other: give it every view of one lock. At a pace you can follow, each guess is
 * answered; when a program's guesses fly past, only the ones that found something are.
 */
export function lockSounds(rows: number, sticky: boolean): (v: LockView) => void {
  let best = 0, full = 0, open = false, last = -Infinity, played = -Infinity;
  return v => {
    if (v.alarm || (open && !v.opened)) { best = full = 0; open = false; }     // from here on it has a new code
    if (v.alarm) { sound?.play("alarm"); return; }
    if (v.opened) { if (!open) opens(); open = true; return; }
    const now = performance.now(), slow = now - last > 400, size = v.right.length / rows;
    const right = v.right.filter(Boolean).length, found = right > best;
    const done = rows < 2 ? 0 : Array.from({ length: rows }, (_, r) => v.right.slice(r * size, (r + 1) * size)).filter(row => row.length && row.every(Boolean)).length;
    const name: SoundName | null = done > full ? "lock" : found ? "right" : !slow ? null : right && !sticky ? "right" : "wrong";
    last = now;
    best = Math.max(best, right);
    full = Math.max(full, done);
    if (!name || (name === "right" && now - played < 240)) return;
    played = now;
    sound?.play(name);
  };
}
