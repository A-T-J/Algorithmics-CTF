import { asset } from "@/lib/assets";
import { kept, recording } from "@/lib/recordings";

/*
 * The game's sound, on the Web Audio API. No three.js, no React.
 *
 * PICKED is what was chosen by ear on /dev/ambiance, from a list of candidates for every sound: the first set
 * (FIRST: files in public/assets/sounds and a few beeps made here) and what scripts/find-sounds.mjs found on
 * Freesound (its previews, kept in the browser: lib/recordings.ts). The picked ones are files of ours.
 *
 * Browsers keep a page silent until the player clicks or presses a key: resume() from that event.
 * Nothing in the game may depend on hearing any of this.
 */

export interface Candidate {
  /** Freesound's number, or "first-..." for the first set */
  id: string;
  name: string;
  /** missing: made here (FIRST) */
  url?: string;
  by?: string;
  seconds?: number;
  downloads?: number;
  stars?: number;
  votes?: number;
}

interface Kind {
  label: string;
  /** how loud its loudest moment is in the game, 0-1, whatever level the file was recorded at */
  level: number;
  /** plays on and on */
  bed?: true;
  /** a bed that wasn't made to loop: its last seconds melt into its first */
  melt?: number;
  /** the longest it may play (s) */
  max: number;
  /** a recording of many: the game plays one at a time, each at most this long (s) */
  each?: number;
}
export const SOUNDS = {
  office: { label: "office", level: 0.008, bed: true, melt: 3, max: 0 },
  people: { label: "people at work", level: 0.05, bed: true, melt: 3, max: 0 },
  music:  { label: "music", level: 0.018, bed: true, max: 0 },
  step:   { label: "footsteps", level: 0.022, max: 5, each: 0.45 },
  chair:  { label: "chair", level: 0.045, max: 4 },
  key:    { label: "keypad key", level: 0.02, max: 2.5, each: 0.25 },
  right:  { label: "right place", level: 0.035, max: 4 },
  wrong:  { label: "nothing right", level: 0.03, max: 4 },
  lock:   { label: "small lock", level: 0.05, max: 4 },
  open:   { label: "last lock", level: 0.06, max: 8 },
  alarm:  { label: "alarm", level: 0.05, max: 6 },
  camera: { label: "camera switch", level: 0.03, max: 2 },
  glitch: { label: "ADAM's glitch", level: 0.05, max: 0.7 },
} as const satisfies Record<string, Kind>;
export type SoundName = keyof typeof SOUNDS;
export const NAMES = Object.keys(SOUNDS) as SoundName[];

/** The first set, as it was on 24 December. */
export const FIRST: Record<SoundName, Candidate[]> = {
  office: [{ id: "first-air", name: "soft air" }, { id: "first-city", name: "air + street far away" }, { id: "first-radio", name: "air + small radio" }],
  people: [],
  music: [],
  step: [{ id: "first-step", name: "carpet" }],
  chair: [{ id: "first-chair-a", name: "short" }, { id: "first-chair-b", name: "creaky" }],
  key: [{ id: "first-key", name: "soft beep" }],
  right: [{ id: "first-right", name: "notes, one per right place" }],
  wrong: [{ id: "first-wrong", name: "low tap" }],
  lock: [{ id: "first-lock", name: "deadbolt" }],
  open: [{ id: "first-open", name: "vault bolt + chord" }],
  alarm: [{ id: "first-alarm", name: "two notes, three times" }],
  camera: [{ id: "first-camera", name: "burst of static" }],
  glitch: [],
};

const picked = (id: string, name: string, by: string, seconds: number): Candidate => ({ id, name, by, seconds, url: asset(`/assets/sounds/picked/${id}.mp3`) });
/** The teacher's choice, 27 December (not yet heard by them: people, glitch). The camera switch stays silent. */
export const PICKED: Partial<Record<SoundName, Candidate>> = {
  office: picked("837886", "JM_AMB_Room Tone 01_MONO", "Julien_Matthey", 93),
  people: picked("108695", "Office Ambience.wav", "DiArchangeli", 55.9),
  music: picked("431304", "Lofi Beat w. bass", "Teacoma", 24.6),
  step: picked("148466", "FOLEY_Footsteps_Carpet_001.wav", "conleec", 35.5),
  chair: FIRST.chair[0],                             // short
  key: FIRST.key[0],                                 // soft beep
  right: picked("330046", "Beep 03 Positive", "PaulMorek", 1),
  wrong: picked("249300", "Access Denied", "suntemple", 0.2),
  lock: FIRST.lock[0],                               // deadbolt
  open: picked("445099", "Vault 2", "lezaarth", 2.7),
  alarm: picked("237423", "Alert 1", "plasterbrain", 4),
  glitch: picked("673772", "Glitch SFX - 0.68 sek.wav", "h0p1r4e7o", 0.7),
};

/** the files of the first set that are among them */
export const PICKED_FIRST: readonly FirstFile[] = ["chair-a", "chair-up", "lock"];
/** what to have in the cache before the game */
export const PICKED_URLS = [...Object.values(PICKED).flatMap(c => c.url ?? []), ...PICKED_FIRST.map(f => asset(`/assets/sounds/${f}.mp3`))];

type Hit = { at: number; dur: number; loudest: number };
interface Clip { buffer: AudioBuffer; whole: Hit; hits: Hit[] }

/** a file: one of ours, or a candidate's from Freesound */
const fileOf = (url: string) => (url.startsWith("/") ? fetch(url).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); }) : recording(url));

/** `files`: which of the first set's to have */
export function createSound(files: readonly FirstFile[] = FILES) {
  const ctx = new AudioContext({ latencyHint: "interactive" });
  const gain = (v: number, to: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
  const master = gain(0, ctx.destination);
  let volume = 0.6, muted = false, closed = false;
  const setLevel = () => master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.05);
  setLevel();
  const first = createFirstSet(ctx, master, files);

  /* ---------- recordings, decoded: the last 16 are kept (a long one is 15 MB) ---------- */
  const clips = new Map<string, Promise<Clip | null>>();
  function load(c: Candidate, kind: Kind) {
    let clip = clips.get(c.id);
    if (!clip) {
      clip = fileOf(c.url!).then(async file => {
        const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
        return { buffer, ...listen(buffer, kind.each) };
      }).catch(e => {
        if (!closed) console.warn(`sound: ${c.name} did not load`, e);
        clips.delete(c.id);                                  // choosing it again tries again
        return null;
      });
    } else clips.delete(c.id);                               // to the end of the line
    clips.set(c.id, clip);
    if (clips.size > 16) clips.delete(clips.keys().next().value!);
    return clip;
  }

  function sound(clip: Clip, h: Hit, level: number, max: number, rate = 1) {
    if (ctx.state !== "running") return null;                // asleep, it would all come out at once on waking
    const src = ctx.createBufferSource(), dur = Math.min(h.dur, max), now = ctx.currentTime;
    const g = gain(0, master), v = Math.min(level / h.loudest, 8);
    src.buffer = clip.buffer;
    src.playbackRate.value = rate;
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(v, now + 0.003);
    g.gain.setValueAtTime(v, now + Math.max(0.003, dur - 0.05));
    g.gain.linearRampToValueAtTime(0, now + dur);
    src.connect(g);
    src.start(now, h.at, dur * rate);
    return { stop() { g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setTargetAtTime(0, ctx.currentTime, 0.02); src.stop(ctx.currentTime + 0.1); } };
  }

  /* ---------- what each sound is now ---------- */
  const chosen: Partial<Record<SoundName, Candidate>> = {}, ready: Partial<Record<SoundName, Clip>> = {}, turn: Partial<Record<SoundName, number>> = {};
  const beds: Partial<Record<SoundName, { stop(): void; wake(): void }>> = {};
  const faders: Partial<Record<SoundName, GainNode>> = {};
  /** what a bed plays through, besides its own level: fade() */
  const fader = (name: SoundName) => (faders[name] ??= gain(1, master));
  let heard: { stop(): void } | null = null, asked = 0, ahead = 0, lastAnswer = 0;

  /** up to two minutes: decoded, because only that loops without a gap (an <audio> element stumbles on every turn of a beat) */
  function loop(c: Candidate, { level, melt }: Kind, to: AudioNode) {
    const out = gain(0, to), src = ctx.createBufferSource();
    let over = false;
    void fileOf(c.url!).then(async file => {
      const whole = await ctx.decodeAudioData(await file.arrayBuffer());
      if (over || closed) return;
      const b = melt && whole.duration > melt * 3 ? melted(ctx, whole, melt) : whole;
      src.buffer = b;
      src.loop = true;
      src.connect(out);
      src.start();
      out.gain.setTargetAtTime(Math.min(level / loudest(b), 30), ctx.currentTime, 0.4);
    }).catch(e => { if (!closed && !over) console.warn(`sound: ${c.name} did not load`, e); });
    return {
      wake() {},
      stop() {
        over = true;
        out.gain.cancelScheduledValues(ctx.currentTime);
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
        setTimeout(() => { if (src.buffer) src.stop(); out.disconnect(); }, 700);
      },
    };
  }

  /** a longer one: from the browser's copy, else streamed; looped, and brought to its level by listening to its first seconds */
  function bed(c: Candidate, level: number, to: AudioNode) {
    const el = new Audio();
    el.crossOrigin = "anonymous";
    el.loop = true;
    const out = gain(0, to), ear = ctx.createAnalyser(), buf = new Float32Array(2048);
    ctx.createMediaElementSource(el).connect(ear).connect(out);
    let loudest = 0, looks = 0;
    const timer = setInterval(() => {
      if (el.paused || el.currentTime < 0.1) return;
      ear.getFloatTimeDomainData(buf);
      loudest = Math.max(loudest, Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length));
      if (loudest > 1e-5) out.gain.setTargetAtTime(Math.min(level / loudest, 30), ctx.currentTime, 0.3);
      if (++looks > 60) clearInterval(timer);
    }, 100);
    let copy = "", over = false;
    const wake = () => { if (el.src && ctx.state === "running" && el.paused) void el.play().catch(() => {}); };
    void kept(c.url!).then(file => {
      if (over) return;
      if (file) copy = URL.createObjectURL(file);
      el.src = copy || c.url!;
      wake();
    });
    return {
      wake,
      stop() {
        over = true;
        clearInterval(timer);
        out.gain.cancelScheduledValues(ctx.currentTime);
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
        setTimeout(() => { el.pause(); el.removeAttribute("src"); el.load(); URL.revokeObjectURL(copy); out.disconnect(); }, 700);
      },
    };
  }

  /** From now on `name` is this one (null: silent). Beds start at once. Resolves when it can be heard; false if it can't. */
  async function choose(name: SoundName, c: Candidate | null): Promise<boolean> {
    const kind: Kind = SOUNDS[name];
    delete ready[name];
    if (c) chosen[name] = c; else delete chosen[name];
    if (kind.bed) {
      beds[name]?.stop();
      delete beds[name];
      if (c) beds[name] = !c.url ? first.bed(c.id) : (c.seconds ?? Infinity) <= 120 ? loop(c, kind, fader(name)) : bed(c, kind.level, fader(name));
      return true;
    }
    if (!c?.url) return true;
    const clip = await load(c, kind);
    if (clip && chosen[name] === c) ready[name] = clip;
    return !!clip;
  }

  /** once, as the game plays it: for footsteps and keys, one of the many in the recording */
  function play(name: SoundName) {
    const kind: Kind = SOUNDS[name], c = chosen[name], clip = ready[name];
    if (!c || kind.bed) return;
    if (!c.url) return first.play(c.id);
    if (!clip) return;
    if (!kind.each) return void sound(clip, clip.whole, kind.level, kind.max);
    const n = clip.hits.length, i = n < 2 ? 0 : ((turn[name] ?? 0) + 1 + Math.floor(Math.random() * (n - 1))) % n;   // never the same one twice in a row
    turn[name] = i;
    sound(clip, clip.hits[i], kind.level * (0.88 + Math.random() * 0.24), kind.each, 0.97 + Math.random() * 0.06);
  }

  return {
    ctx,
    /** the first set's files are in */
    ready: first.ready,
    async resume() {
      await ctx.resume();
      Object.values(beds).forEach(b => b?.wake());
    },
    /** for measuring: what comes out, after the volume */
    output: master as AudioNode,
    setVolume(v: number) { volume = v; setLevel(); },
    setMuted(v: boolean) { muted = v; setLevel(); },
    choose, play,
    /** a bed (a recording) goes to this much of its level, 0-1, in about `s` seconds */
    fade(name: SoundName, to: number, s: number) { fader(name).gain.setTargetAtTime(to, ctx.currentTime, Math.max(s / 3, 0.01)); },
    /** choose it and hear it: the whole recording, never fainter than it takes to judge it. The one before stops. */
    async audition(name: SoundName, c: Candidate): Promise<boolean> {
      const n = ++asked, kind: Kind = SOUNDS[name];
      heard?.stop();
      heard = null;
      const ok = await choose(name, c), clip = ready[name];
      if (n !== asked || kind.bed) return ok;                // flipped on to the next one meanwhile
      if (!c.url) first.play(c.id);
      else if (clip) heard = sound(clip, clip.whole, Math.max(kind.level, 0.05), kind.max);
      return ok;
    },
    /** have these here before they are asked for, one after the other; a later call replaces the list */
    async prefetch(name: SoundName, next: readonly Candidate[]) {
      const n = ++ahead, kind: Kind = SOUNDS[name];
      if (!kind.bed) for (const c of next) { if (n !== ahead || closed) return; if (c.url) await load(c, kind); }
    },
    /** the lock's answer to a guess. When guesses fly past, at most ~4 a second are heard. */
    answer(right: readonly boolean[]) {
      if (ctx.currentTime - lastAnswer < 0.24) return;
      lastAnswer = ctx.currentTime;
      if (right.some(Boolean) && chosen.right?.id === "first-right") first.notes(right);
      else play(right.some(Boolean) ? "right" : "wrong");
    },
    /** getting up: only the first set has a sound for it */
    standUp() { if (chosen.chair && !chosen.chair.url) first.play("first-chair-up"); },
    phone: first.phone,
    /** where the player stands and which way the camera looks (the radio stands on a desk) */
    listen: first.listen,
    dispose() {
      closed = true;
      Object.values(beds).forEach(b => b?.stop());
      void ctx.close();
    },
  };
}
export type Sound = ReturnType<typeof createSound>;

/** The loudest 2048 samples (RMS). */
function loudest(b: AudioBuffer) {
  const x = b.getChannelData(0);
  let best = 1e-5;
  for (let i = 0; i + 2048 <= x.length; i += 2048) {
    let e = 0;
    for (let j = i; j < i + 2048; j++) e += x[j] * x[j];
    best = Math.max(best, Math.sqrt(e / 2048));
  }
  return best;
}

/** The same recording, `s` seconds shorter: it starts with its own end fading out under its beginning, so it loops unheard. */
function melted(ctx: BaseAudioContext, b: AudioBuffer, s: number) {
  const n = Math.round(s * b.sampleRate), length = b.length - n, out = ctx.createBuffer(b.numberOfChannels, length, b.sampleRate);
  for (let c = 0; c < b.numberOfChannels; c++) {
    const from = b.getChannelData(c), to = out.getChannelData(c);
    to.set(from.subarray(0, length));
    for (let i = 0; i < n; i++) to[i] = from[i] * Math.sin((i / n) * Math.PI / 2) + from[length + i] * Math.cos((i / n) * Math.PI / 2);
  }
  return out;
}

/** Where a recording's sound is: all of it without the silence around it, and each separate hit (at most `each` long). */
function listen(b: AudioBuffer, each?: number): { whole: Hit; hits: Hit[] } {
  const x = b.getChannelData(0), n = Math.round(b.sampleRate * 0.01), rms: number[] = [];
  for (let i = 0; i < x.length; i += n) {
    let e = 0;
    for (let j = i; j < Math.min(x.length, i + n); j++) e += x[j] * x[j];
    rms.push(Math.sqrt(e / n));
  }
  const loud = (from: number, to: number) => {               // the loudest 50 ms
    let best = 1e-4;
    for (let i = from; i < Math.max(from + 1, to - 4); i++) best = Math.max(best, Math.sqrt(rms.slice(i, i + 5).reduce((s, v) => s + v * v, 0) / 5));
    return best;
  };
  const sorted = [...rms].sort((p, q) => p - q), at = (k: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * k))];
  const top = at(0.995), floor = at(0.2), over = Math.max(top * 0.1, Math.min(floor * 2.5, top * 0.5));
  const starts: number[] = [];
  let last = -1000;
  rms.forEach((v, i) => { if (v > over) { if (i - last > 10) starts.push(i); last = i; } });
  if (!starts.length) starts.push(0);
  const hit = (from: number, to: number): Hit => {
    const t = Math.max(0, from * 0.01 - 0.012);
    return { at: t, dur: Math.min(b.duration, to * 0.01) - t, loudest: loud(from, to) };
  };
  const whole = hit(starts[0], Math.min(rms.length, last + 30));
  if (!each) return { whole, hits: [whole] };
  // the ones about as loud as the others: not the scuffs, not the one that was dropped
  const hits = starts.map((s, i) => hit(s, Math.min(rms.length, starts[i + 1] ?? Infinity, s + Math.round(each * 100))));
  const middle = hits.map(h => h.loudest).sort((p, q) => p - q)[hits.length >> 1];
  return { whole, hits: hits.filter(h => h.loudest > middle * 0.5 && h.loudest < middle * 2).slice(0, 12) };
}

/* =====================================================================
   The first set, exactly as it was: soft beds and notes made here, and a few recordings
   ===================================================================== */
const FILES = ["air", "city", "guitar", "steps", "chair-a", "chair-b", "chair-up", "lock", "vault", "phone"] as const;
type FirstFile = (typeof FILES)[number];
/** loops with no seam: seconds, starting PAD into the file (it carries a little of itself on both sides) */
const LOOP = { air: 40, city: 57 }, PAD = 0.1;
/** notes for places found: a scale with no sour notes in any order */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16];
/** the radio stands on the desk in front of yours; its song, then a rest (s) */
const RADIO = { x: 0.35, z: -2.8 }, RADIO_REST = 25;

function createFirstSet(ctx: AudioContext, master: AudioNode, files: readonly FirstFile[]) {
  const gain = (v: number, to: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
  const filter = (type: BiquadFilterType, hz: number, to: AudioNode, q = 0.7) => {
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = hz; f.Q.value = q;
    f.connect(to);
    return f;
  };
  const buffers = new Map<string, AudioBuffer>(), listener = { x: 0, z: 0, yaw: 0 };
  let move: (() => void) | null = null, hiss: AudioBuffer | null = null, lastStep = -1;

  const ready = Promise.all(files.map(async f => {
    try { buffers.set(f, await ctx.decodeAudioData(await (await fetch(asset(`/assets/sounds/${f}.mp3`))).arrayBuffer())); }
    catch { /* that one stays silent */ }
  })).then(() => {});

  function file(name: (typeof FILES)[number], to: AudioNode, o: { gain?: number; rate?: number; offset?: number; dur?: number; pan?: number } = {}) {
    const buffer = buffers.get(name);
    if (!buffer || ctx.state !== "running") return null;
    const src = ctx.createBufferSource(), pan = ctx.createStereoPanner();
    src.buffer = buffer;
    src.playbackRate.value = o.rate ?? 1;
    pan.pan.value = o.pan ?? 0;
    src.connect(pan).connect(gain(o.gain ?? 1, to));
    src.start(0, o.offset ?? 0, o.dur);
    return src;
  }
  function tone(hz: number, o: { after?: number; dur: number; gain: number; type?: OscillatorType; attack?: number; to?: AudioNode }) {
    if (ctx.state !== "running") return;
    const t = ctx.currentTime + (o.after ?? 0), osc = ctx.createOscillator(), g = gain(0, o.to ?? master);
    osc.type = o.type ?? "sine";
    osc.frequency.value = hz;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.gain, t + (o.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(g);
    osc.start(t);
    osc.stop(t + o.dur + 0.02);
  }
  const semis = (n: number) => 523.25 * 2 ** (n / 12);
  /** how loud and how far left or right something is from where the player stands */
  function heard(s: { x: number; z: number }, reach: number) {
    const dx = s.x - listener.x, dz = s.z - listener.z, d = Math.hypot(dx, dz);
    const side = d > 0.01 ? (dx * Math.cos(listener.yaw) - dz * Math.sin(listener.yaw)) / d : 0;
    return { gain: 1 / (1 + (d / reach) ** 2), pan: side * Math.min(1, d / 1.5) * 0.7 };
  }
  function notes(right: readonly boolean[]) {
    right.flatMap((r, i) => (r ? [i] : [])).slice(-8).forEach((p, n) => tone(semis(SCALE[p % SCALE.length]), { after: n * 0.055, dur: 0.22, gain: 0.05 }));
  }

  /** a mono loop twice, half a loop apart, one on each side: wide and even */
  function wide(name: "air" | "city", to: AudioNode) {
    const both = [-0.8, 0.8].map((side, i) => {
      const src = ctx.createBufferSource(), p = ctx.createStereoPanner();
      Object.assign(src, { buffer: buffers.get(name) ?? null, loop: true, loopStart: PAD, loopEnd: PAD + LOOP[name] });
      p.pan.value = side;
      src.connect(p).connect(to);
      src.start(0, PAD + i * LOOP[name] * 0.5);
      return src;
    });
    return () => both.forEach(s => s.stop());
  }
  function radio(to: AudioNode) {
    const g = gain(0, to), pan = ctx.createStereoPanner(), speaker = filter("highpass", 260, filter("lowpass", 2600, pan));
    pan.connect(g);
    let src: AudioBufferSourceNode | null = null, timer: ReturnType<typeof setTimeout> | undefined, over = false;
    const song = () => {
      if (over) return;
      src = file("guitar", speaker);
      if (src) src.onended = () => { timer = setTimeout(song, RADIO_REST * 1000); };
      else timer = setTimeout(song, 500);
    };
    song();
    move = () => {
      const h = heard(RADIO, 2.4);
      g.gain.setTargetAtTime(0.42 * h.gain, ctx.currentTime, 0.1);
      pan.pan.setTargetAtTime(h.pan, ctx.currentTime, 0.1);
    };
    move();
    return () => { over = true; move = null; clearTimeout(timer); src?.stop(); };
  }

  const plays: Record<string, () => void> = {
    "first-step"() {
      let i = Math.floor(Math.random() * 8);
      if (i === lastStep) i = (i + 1) % 8;
      lastStep = i;
      file("steps", master, { offset: i * 0.5, dur: 0.4, gain: 0.3, rate: 0.94 + Math.random() * 0.12 });
    },
    "first-chair-a": () => file("chair-a", master, { gain: 0.4 }),
    "first-chair-b": () => file("chair-b", master, { gain: 0.32 }),
    "first-chair-up": () => file("chair-up", master, { gain: 0.16 }),
    "first-key": () => tone(1046 * (0.985 + Math.random() * 0.03), { dur: 0.06, gain: 0.05, type: "triangle" }),
    "first-right": () => notes([true, false, true, false, true]),
    "first-wrong": () => tone(196, { dur: 0.09, gain: 0.07 }),
    "first-lock": () => file("lock", master, { gain: 0.35 }),
    "first-open"() {
      file("vault", master, { gain: 0.4 });
      [-12, -8, -5, 0].forEach((n, i) => tone(semis(n), { after: 0.75 + i * 0.07, dur: 2.2, gain: 0.05, attack: 0.05 }));
    },
    "first-alarm"() {
      const soft = filter("lowpass", 1500, master);
      for (let i = 0; i < 3; i++) for (const [n, hz] of [622, 466].entries())
        tone(hz, { after: i * 0.75 + n * 0.3, dur: 0.32, gain: 0.13 * 0.7 ** i, type: "triangle", attack: 0.02, to: soft });
    },
    "first-camera"() {
      if (ctx.state !== "running") return;
      if (!hiss) {
        hiss = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.45), ctx.sampleRate);
        const d = hiss.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 1.5;
      }
      const src = ctx.createBufferSource();
      src.buffer = hiss;
      src.connect(filter("bandpass", 1700, gain(0.11, master), 0.6));
      src.start();
    },
  };

  return {
    ready, notes,
    play(id: string) { plays[id]?.(); },
    phone() {
      const h = heard({ x: 1.6, z: -9.8 }, 5);
      file("phone", filter("lowpass", 1500, master), { gain: 0.05 + 0.25 * h.gain, pan: h.pan });
    },
    listen(x: number, z: number, yaw: number) {
      Object.assign(listener, { x, z, yaw });
      if (ctx.state === "running") move?.();
    },
    bed(id: string) {
      const out = gain(0, master), stops: (() => void)[] = [];
      let over = false;
      void ready.then(() => {
        if (over || ctx.state === "closed") return;
        out.gain.setTargetAtTime(1, ctx.currentTime, 0.8);
        if (id === "first-city") stops.push(wide("city", filter("lowpass", 2400, gain(0.3, out))));
        else stops.push(wide("air", filter("lowpass", 850, gain(id === "first-radio" ? 0.16 : 0.26, out))));
        if (id === "first-radio") stops.push(radio(out));
      });
      return {
        wake() {},
        stop() {
          over = true;
          if (ctx.state === "closed") return;
          out.gain.cancelScheduledValues(ctx.currentTime);
          out.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
          setTimeout(() => stops.forEach(s => s()), 1800);
        },
      };
    },
  };
}
