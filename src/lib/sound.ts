import { asset } from "@/lib/assets";

/*
 * The game's sound, on the Web Audio API: quiet music and short recordings, nothing synthesised and no
 * room noise. Files are in public/assets/sounds (all CC0, see LICENSE.md there). No three.js, no React.
 *
 * Every sound has a few candidates to choose from (/dev/ambiance); the one picked stays, the rest go.
 * Browsers keep a page silent until the player clicks or presses a key: resume() from that event.
 * Nothing in the game may depend on hearing any of this.
 */

interface Choice {
  /** files in sounds/try; several names in one entry are played in turn (footsteps) */
  files: readonly (string | readonly string[])[];
  /** how loud its loudest moment is, 0-1, whatever level the file was recorded at */
  level: number;
}

export const CHOICES = {
  step:  { files: [["footstep_carpet_000", "footstep_carpet_001", "footstep_carpet_002", "footstep_carpet_003", "footstep_carpet_004"]], level: 0.022 },
  chair: { files: ["chair_1", "chair_2", "chair_3", "chair_4"], level: 0.045 },
  key:   { files: ["tick_004", "click_002", "click_001", "tick_001", "select_002"], level: 0.018 },
  right: { files: ["select_001", "pluck_002", "glass_002", "select_007", "drop_001"], level: 0.035 },
  wrong: { files: ["back_002", "click_005", "bong_001", "error_008"], level: 0.03 },
  lock:  { files: ["switch_002", "impactMetal_light_004", "impactMetal_medium_001", "switch_004"], level: 0.05 },
  open:  { files: ["confirmation_001", "confirmation_002", "confirmation_004", "impactMetal_heavy_001"], level: 0.06 },
  alarm: { files: ["error_006", "error_005", "error_003", "error_007"], level: 0.06 },
  camera: { files: ["glitch_002", "close_001", "open_001"], level: 0.03 },
} as const satisfies Record<string, Choice>;
export type SoundName = keyof typeof CHOICES;
export const NAMES = Object.keys(CHOICES) as SoundName[];

/** quiet lo-fi by HoliznaCC0 */
export const MUSIC = ["Calm Currents", "Tokyo Sunset", "Shimmer", "Infinite Echoes", "Bubbles"] as const;
const MUSIC_LEVEL = 0.32;

const url = (file: string) => asset(`/assets/sounds/try/${file}`);
const listOf = (f: string | readonly string[]) => (typeof f === "string" ? [f] : f);

export function createSound() {
  const ctx = new AudioContext({ latencyHint: "interactive" });
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  let volume = 0.6, muted = false, closed = false;
  const setLevel = () => master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.05);
  setLevel();

  /* ---------- short sounds ---------- */
  const clips = new Map<string, { buffer: AudioBuffer; loudest: number; peak: number }>();
  async function load(file: string) {
    if (clips.has(file)) return;
    try {
      const r = await fetch(url(file.startsWith("chair") ? `${file}.mp3` : `${file}.ogg`));
      if (!r.ok) throw new Error(String(r.status));
      const buffer = await ctx.decodeAudioData(await r.arrayBuffer());
      clips.set(file, { buffer, ...measure(buffer) });
    } catch (e) {
      if (!closed) console.warn(`sound: ${file} did not load`, e);     // that one stays silent
    }
  }
  const ready = Promise.all([...NAMES.flatMap(n => CHOICES[n].files.flatMap(f => [...listOf(f)])), "chair_up"].map(load)).then(() => {});

  function clip(file: string, level: number, rate = 1) {
    const c = clips.get(file);
    if (!c || ctx.state !== "running") return;               // asleep, they would all come out at once on waking
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = c.buffer;
    src.playbackRate.value = rate;
    // every file at the same loudness; a very short click is held back by its peak instead
    g.gain.value = Math.min(level / c.loudest, 0.3 / c.peak);
    src.connect(g).connect(master);
    src.start();
  }

  const picks = Object.fromEntries(NAMES.map(n => [n, 0])) as Record<SoundName, number>;
  let foot = 0, lastAnswer = 0;
  function play(name: SoundName) {
    const { files, level }: Choice = CHOICES[name], f = files[picks[name]];
    if (!f) return;                                          // "none"
    const list = listOf(f);
    if (list.length === 1) return clip(list[0], level);
    foot = (foot + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;   // never the same one twice in a row
    clip(list[foot], level * (0.85 + Math.random() * 0.3), 0.96 + Math.random() * 0.08);
  }

  /* ---------- music: streamed, not decoded into memory ---------- */
  let song: { el: HTMLAudioElement; out: GainNode } | null = null;
  function setMusic(i: number | null) {
    const old = song;
    song = null;
    if (old) {
      old.out.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
      setTimeout(() => { old.el.pause(); old.el.removeAttribute("src"); old.out.disconnect(); }, 2000);
    }
    if (i === null || !MUSIC[i] || closed) return;
    const el = new Audio(url(`music-${i + 1}.mp3`)), out = ctx.createGain();
    el.loop = true;
    out.gain.value = 0;
    ctx.createMediaElementSource(el).connect(out).connect(master);
    out.gain.setTargetAtTime(MUSIC_LEVEL, ctx.currentTime, 0.8);
    song = { el, out };
    if (ctx.state === "running") void el.play().catch(() => {});
  }

  return {
    ctx,
    /** every short sound is in (or given up on) */
    ready,
    /** call from a click or a key press */
    async resume() {
      await ctx.resume();
      if (song?.el.paused) await song.el.play().catch(() => {});
    },
    /** for measuring: what comes out, after the volume */
    output: master as AudioNode,
    setVolume(v: number) { volume = v; setLevel(); },
    setMuted(v: boolean) { muted = v; setLevel(); },
    /** one of MUSIC, or null for silence */
    setMusic,
    /** which candidate a sound uses; one past the last is "none" */
    pick(name: SoundName, i: number) { picks[name] = i; },
    play,
    /** getting up from the chair */
    standUp() { if (CHOICES.chair.files[picks.chair]) clip("chair_up", 0.02); },
    /** the lock's answer to a guess. When guesses fly past, at most ~4 a second are heard. */
    answer(anyRight: boolean) {
      if (ctx.currentTime - lastAnswer < 0.24) return;
      lastAnswer = ctx.currentTime;
      play(anyRight ? "right" : "wrong");
    },
    dispose() {
      closed = true;
      song?.el.pause();
      void ctx.close();
    },
  };
}
export type Sound = ReturnType<typeof createSound>;

/** The loudest 50 ms (RMS) and the highest peak. */
function measure(b: AudioBuffer) {
  const x = b.getChannelData(0), n = Math.round(b.sampleRate * 0.05);
  let loudest = 1e-4, peak = 1e-4;
  for (let i = 0; i < x.length; i += n >> 1) {
    let e = 0;
    for (let j = i; j < Math.min(x.length, i + n); j++) { e += x[j] * x[j]; peak = Math.max(peak, Math.abs(x[j])); }
    loudest = Math.max(loudest, Math.sqrt(e / n));
  }
  return { loudest, peak };
}
