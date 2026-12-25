"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type * as THREE from "three";
import Button from "@/components/crt/Button";
import { crewMember } from "@/lib/crew/roster";
import type { OfficeHandle, SeatState } from "@/lib/office/engine";
import type { createLife } from "@/lib/office/life";
import { CHOICES, createSound, MUSIC, NAMES, type Sound, type SoundName } from "@/lib/sound";
import { loadPlayer } from "@/lib/storage";

const LABEL: Record<SoundName, string> = {
  step: "footstep", chair: "chair", key: "keypad key", right: "right place", wrong: "nothing right",
  lock: "small lock opens", open: "last lock opens", alarm: "alarm", camera: "camera switch",
};

const CODE = "K7#QA2!M";
/** each try: when (s) the lock answers, and which places are right. Slow, then fast, as in the game */
const TRIES: [number, number[]][] = [
  [1.3, []], [3.0, [2]], [4.7, [2, 5]],
  ...Array.from({ length: 12 }, (_, i): [number, number[]] => [5.4 + i * 0.16, [2, 5, 0, 7].slice(0, 2 + Math.floor(i / 5))]),
  [7.7, [2, 5, 0, 7, 3, 1]], [9.4, [0, 1, 2, 3, 4, 5, 6, 7]],
];

/**
 * /dev/ambiance: the real office with sound, and a panel to flip through the candidates for every sound.
 * Development only (it reaches the scene through the engine's __office).
 */
export default function AmbianceDemo() {
  const host = useRef<HTMLDivElement>(null);
  const sound = useRef<Sound | null>(null);
  const life = useRef<ReturnType<typeof createLife> | null>(null);
  const office = useRef<OfficeHandle | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [music, setMusic] = useState(0);             // MUSIC.length = none, as for the sounds
  const [picks, setPicks] = useState(() => Object.fromEntries(NAMES.map(n => [n, 0])) as Record<SoundName, number>);
  const [volume, setVolume] = useState(60);
  const [awake, setAwake] = useState(false);
  const [near, setNear] = useState(false);
  const [seat, setSeat] = useState<SeatState>("walking");
  const [cells, setCells] = useState<readonly number[] | null>(null);

  const pickMusic = useCallback((i: number) => { setMusic(i); sound.current?.setMusic(i < MUSIC.length ? i : null); }, []);
  /** the next (or the one before) candidate, played at once; after the last comes "none" */
  function flip(name: SoundName, by: number) {
    const n = CHOICES[name].files.length + 1, i = (picks[name] + by + n) % n;
    setPicks(p => ({ ...p, [name]: i }));
    sound.current?.pick(name, i);
    sound.current?.play(name);
  }

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    const s = createSound();
    sound.current = s;
    s.setMusic(0);
    if (process.env.NODE_ENV !== "production") Object.assign(window, { __sound: s });
    const wake = () => { void s.resume().then(() => { if (!cancelled) setAwake(true); }); };
    addEventListener("pointerdown", wake);
    addEventListener("keydown", wake);

    // one task later, so React's development double effect doesn't build the office twice
    const t = setTimeout(async () => {
      const [{ createOffice }, fontsModule, { createBodyWatch }, { createLife }] = await Promise.all([
        import("@/lib/office/engine"), import("@/lib/office/fonts"), import("@/lib/office/body"), import("@/lib/office/life"),
      ]);
      const fonts = fontsModule.officeFonts();
      await fontsModule.loadOfficeFonts(fonts);
      if (cancelled) return;
      const me = crewMember(loadPlayer()?.character);
      let body: ReturnType<typeof createBodyWatch> | null = null, last = performance.now();
      const o = createOffice(el, {
        fonts, explore: true, interact: true, fly: false, crew: { id: me.id, female: me.female },
        reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
        onPrompt: setNear,
        onSeat: setSeat,
        paintPage: (g, w, h) => {
          g.fillStyle = "#061008"; g.fillRect(0, 0, w, h);
          g.fillStyle = "#6dff8e"; g.textAlign = "center"; g.font = `${h * 0.1}px ${fonts.mono}`;
          g.fillText("the game goes here", w / 2, h * 0.48);
          g.fillText("F9: stand up", w / 2, h * 0.62);
        },
        onExplore: () => {
          const t = performance.now(), dt = Math.min(0.1, (t - last) / 1000);
          last = t;
          body?.update(true);
          life.current?.update(dt);
        },
      });
      office.current = o;
      await o.built.catch(() => {});
      const scene = (window as { __office?: { scene: THREE.Scene } }).__office?.scene;
      if (cancelled || !scene) return;
      life.current = createLife(scene, fonts.mono);
      body = createBodyWatch(scene, { step: () => s.play("step"), sit: () => s.play("chair"), rise: () => s.standUp() });
    }, 0);
    const pending = timers.current;
    return () => {
      cancelled = true;
      clearTimeout(t);
      pending.forEach(clearTimeout);
      removeEventListener("pointerdown", wake);
      removeEventListener("keydown", wake);
      life.current?.dispose();
      life.current = null;
      office.current?.dispose();
      office.current = null;
      s.dispose();
      sound.current = null;
    };
  }, []);

  // 1-5 switch the music while you walk, with the mouse still in the game; 0 is none
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = /^Digit([0-5])$/.exec(e.code)?.[1];
      if (n && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) pickMusic(n === "0" ? MUSIC.length : Number(n) - 1);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [pickMusic]);

  const later = (s: number, f: () => void) => timers.current.push(setTimeout(f, s * 1000));

  /** a whole break-in, about 12 s: three slow tries, a fast stretch, the last one opens the door */
  function breakIn() {
    if (cells) return;
    const play = (n: SoundName) => sound.current?.play(n);
    setCells([]);
    play("camera");
    for (const [at, right] of TRIES) {
      if (at < 5 || at > 9) for (let i = 0; i < 8; i++) later(at - 1.1 + i * 0.12, () => play("key"));
      later(at, () => {
        setCells(right);
        if (right.length === 8) play("open"); else sound.current?.answer(right.length > 0);
      });
    }
    later(12, () => setCells(null));
  }

  /** the panel must not keep the keyboard: E and WASD belong to the office */
  const letGo = () => setTimeout(() => (document.activeElement as HTMLElement | null)?.blur(), 0);
  const nth = (i: number, n: number) => (i < n ? `${i + 1}/${n}` : "none");

  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <div ref={host} className="absolute inset-0" aria-hidden="true" />
      {seat === "walking" && near && <div className="text-ph" style={PROMPT}>[E] SIT DOWN</div>}
      <aside className="bg-crt text-ph" style={PANEL} onClick={letGo}>
        <p>{awake ? "Click the office to walk. Esc: mouse back." : "Click anywhere to turn the sound on."}</p>

        <section>
          <h2 className="text-ph-dim" style={PLAIN}>Music (keys 1-5, 0 = none)</h2>
          <div style={LINE}>
            <span style={{ flex: 1 }}>{MUSIC[music] ?? "no music"}</span>
            <Button aria-label="previous song" onClick={() => pickMusic((music + MUSIC.length) % (MUSIC.length + 1))}>-</Button>
            <span style={COUNT}>{nth(music, MUSIC.length)}</span>
            <Button aria-label="next song" onClick={() => pickMusic((music + 1) % (MUSIC.length + 1))}>+</Button>
          </div>
        </section>

        <section>
          <h2 className="text-ph-dim" style={PLAIN}>Sounds: click a name to hear it, + for another</h2>
          {NAMES.map(name => (
            <div key={name} style={LINE}>
              <button type="button" className="hover:text-ph-hi" style={{ flex: 1, textAlign: "left", cursor: "pointer" }} onClick={() => sound.current?.play(name)}>{LABEL[name]}</button>
              <Button aria-label={`${LABEL[name]}: previous`} onClick={() => flip(name, -1)}>-</Button>
              <span style={COUNT}>{nth(picks[name], CHOICES[name].files.length)}</span>
              <Button aria-label={`${LABEL[name]}: next`} onClick={() => flip(name, 1)}>+</Button>
            </div>
          ))}
          <Button onClick={breakIn} disabled={!!cells}>play a whole break-in</Button>
          {cells && (
            <p aria-hidden="true" style={{ whiteSpace: "pre", paddingLeft: "1ch" }}>
              {Array.from(CODE, (c, i) => <span key={i} className={cells.includes(i) ? "text-ph-hi" : "text-ph-faint"}>{cells.includes(i) ? c : "_"} </span>)}
            </p>
          )}
        </section>

        <section>
          <h2 className="text-ph-dim" style={PLAIN}>Things that happen (look down the aisle)</h2>
          <Button onClick={() => life.current?.flicker()}>a light flickers</Button>
          <Button onClick={() => life.current?.say("hello?", "is anyone", "still here")}>ADAM writes</Button>
        </section>

        <label className="text-ph-dim" style={{ display: "flex", gap: "1ch", alignItems: "center" }}>
          Volume
          <input type="range" min={0} max={100} value={volume} style={{ flex: 1, accentColor: "#6dff8e" }}
            onChange={e => { const v = Number(e.target.value); setVolume(v); sound.current?.setVolume(v / 100); }} />
        </label>
      </aside>
    </div>
  );
}

// inline styles: a development page, and new utility classes can be missing from the cached CSS
const PANEL: CSSProperties = {
  position: "absolute", right: 12, top: 12, width: 372, maxHeight: "calc(100% - 24px)", overflow: "auto", zIndex: 20,
  padding: "12px 16px", display: "grid", gap: 12, fontFamily: "var(--font-vt323), monospace", fontSize: 20, lineHeight: 1.2,
};
const PLAIN: CSSProperties = { fontWeight: 400, fontSize: "inherit" };
const LINE: CSSProperties = { display: "flex", alignItems: "baseline" };
const COUNT: CSSProperties = { width: "5ch", textAlign: "center" };
const PROMPT: CSSProperties = {
  position: "absolute", left: "50%", bottom: 24, transform: "translateX(-50%)", pointerEvents: "none",
  font: "22px/1.2 var(--font-vt323), monospace", textShadow: "0 1px 3px rgb(0 0 0 / 0.9)",
};
