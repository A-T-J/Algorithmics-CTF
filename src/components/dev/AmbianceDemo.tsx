"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import Button from "@/components/crt/Button";
import { crewMember } from "@/lib/crew/roster";
import type { OfficeHandle, SeatState } from "@/lib/office/engine";
import type { createLife } from "@/lib/office/life";
import { keepAll } from "@/lib/recordings";
import { createSound, FIRST, NAMES, PICKED, SOUNDS, type Candidate, type Sound, type SoundName } from "@/lib/sound";
import { loadPlayer } from "@/lib/storage";
import found from "./sound-candidates.json";

/** the first set, then what scripts/find-sounds.mjs found, best first (a picked one from our own copy) */
const LISTS = Object.fromEntries(NAMES.map(n => [n, [...FIRST[n], ...((found as Partial<Record<SoundName, Candidate[]>>)[n] ?? [])]
  .map(c => (PICKED[n]?.id === c.id ? { ...c, ...PICKED[n] } : c))])) as Record<SoundName, Candidate[]>;
const FOUND = Object.keys(found).length > 0;
const TABS = NAMES.filter(n => LISTS[n].length > 0);
const FILES = Object.fromEntries(NAMES.map(n => [n, LISTS[n].flatMap(c => c.url ?? [])])) as Record<SoundName, string[]>;
/** the short ones come down first: all of them take less time than the music */
const seconds = (n: SoundName) => LISTS[n].reduce((s, c) => s + (c.seconds ?? 0), 0);
const SHORT_FIRST = [...NAMES].sort((a, b) => seconds(a) - seconds(b));
const TOTAL = new Set(NAMES.flatMap(n => FILES[n])).size;
/** the ones kept, so a refresh doesn't lose an hour of listening */
const KEPT = "algoheist.sounds.kept";
type Ids = Partial<Record<SoundName, string[]>>;
/** what the page starts with */
const CHOSEN = Object.fromEntries(NAMES.flatMap(n => (PICKED[n] ? [[n, PICKED[n].id]] : []))) as Partial<Record<SoundName, string>>;
const thousands = (n: number) => (n < 1000 ? String(n) : `${(n / 1000).toFixed(1)}k`);

const CODE = "K7#QA2!M";
/** each try: when (s) the lock answers, and which places are right. Slow, then fast, as in the game */
const TRIES: [number, number[]][] = [
  [1.3, []], [3.0, [2]], [4.7, [2, 5]],
  ...Array.from({ length: 12 }, (_, i): [number, number[]] => [5.4 + i * 0.16, [2, 5, 0, 7].slice(0, 2 + Math.floor(i / 5))]),
  [7.7, [2, 5, 0, 7, 3, 1]], [9.4, [0, 1, 2, 3, 4, 5, 6, 7]],
];

/**
 * /dev/ambiance: the real office with sound, and a list of candidates for every sound to go through by ear.
 */
export default function AmbianceDemo() {
  const host = useRef<HTMLDivElement>(null);
  const sound = useRef<Sound | null>(null);
  const life = useRef<ReturnType<typeof createLife> | null>(null);
  const office = useRef<OfficeHandle | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const list = useRef<HTMLUListElement>(null);
  /** the tab opened last: its files are downloaded before the others */
  const wanted = useRef<SoundName | null>(null);
  /** null: "my picks", what every sound is right now */
  const [tab, setTab] = useState<SoundName | null>(null);
  const [picks, setPicks] = useState(CHOSEN);
  const [kept, setKept] = useState<Ids>({});
  const [broken, setBroken] = useState<readonly string[]>([]);
  const [loading, setLoading] = useState<string | null>(null);
  /** how many recordings are in the browser */
  const [stored, setStored] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [volume, setVolume] = useState(60);
  const [awake, setAwake] = useState(false);
  const [near, setNear] = useState(false);
  const [seat, setSeat] = useState<SeatState>("walking");
  const [cells, setCells] = useState<readonly number[] | null>(null);

  // read after mounting: the server has no localStorage
  useEffect(() => {
    const t = setTimeout(() => { try { setKept(JSON.parse(localStorage.getItem(KEPT) ?? "{}")); } catch { /* start over */ } }, 0);
    return () => clearTimeout(t);
  }, []);

  /** use it in the game from now on, and hear it */
  const pick = useCallback((name: SoundName, c: Candidate) => {
    setPicks(p => ({ ...p, [name]: c.id }));
    setLoading(c.id);
    void sound.current?.audition(name, c).then(ok => {
      setLoading(l => (l === c.id ? null : l));
      setBroken(b => (ok ? b.filter(id => id !== c.id) : [...b, c.id]));
    });
    const all = LISTS[name], at = all.indexOf(c);
    void sound.current?.prefetch(name, all.slice(at + 1, at + 4));
  }, []);
  function silence(name: SoundName) {
    setPicks(p => ({ ...p, [name]: undefined }));
    void sound.current?.choose(name, null);
  }
  function keep(name: SoundName, id: string) {
    const was = kept[name] ?? [], next = { ...kept, [name]: was.includes(id) ? was.filter(k => k !== id) : [...was, id] };
    setKept(next);
    localStorage.setItem(KEPT, JSON.stringify(next));
  }
  /** everything as it was picked */
  function reset() {
    setPicks(CHOSEN);
    for (const n of NAMES) if (picks[n] !== CHOSEN[n]) void sound.current?.choose(n, PICKED[n] ?? null);
  }
  /** what the list shows: every sound's own pick, or one sound's candidates */
  const rows: { name: SoundName; c: Candidate }[] = tab
    ? LISTS[tab].map(c => ({ name: tab, c }))
    : NAMES.flatMap(name => LISTS[name].filter(c => c.id === picks[name]).map(c => ({ name, c })));
  /** down and up go through the list, playing each; Space keeps one */
  function onListKey(e: KeyboardEvent<HTMLUListElement>) {
    if (e.ctrlKey || e.metaKey || e.altKey || !["ArrowDown", "ArrowUp", " "].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();                             // the arrows also walk
    const at = rows.findIndex(r => r.c.id === (document.activeElement as HTMLElement | null)?.dataset.id);
    if (e.key === " ") { if (at >= 0 && !e.repeat) keep(rows[at].name, rows[at].c.id); return; }
    const to = rows[Math.min(rows.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))];
    if (!to) return;
    list.current?.querySelector<HTMLElement>(`[data-id="${to.c.id}"]`)?.focus();
    pick(to.name, to.c);
  }
  async function copy() {
    const text = NAMES.flatMap(n => (kept[n] ?? []).flatMap(id => { const c = LISTS[n].find(c => c.id === id); return c ? [`${SOUNDS[n].label}: ${c.name} (${c.id})`] : []; })).join("\n");
    await navigator.clipboard.writeText(text || "nothing kept yet");
    setCopied(true);
    timers.current.push(setTimeout(() => setCopied(false), 1500));
  }

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false, stopKeeping = () => {};
    const s = createSound();
    sound.current = s;
    for (const n of NAMES) void s.choose(n, PICKED[n] ?? null);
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
        onPrompt: what => setNear(what === "pc"),
        onSeat: setSeat,
        paintPage: (g, w, h) => {
          g.fillStyle = "#061008"; g.fillRect(0, 0, w, h);
          g.fillStyle = "#6dff8e"; g.textAlign = "center"; g.font = `${h * 0.1}px ${fonts.mono}`;
          g.fillText("the game goes here", w / 2, h * 0.48);
          g.fillText("F9: stand up", w / 2, h * 0.62);
        },
        onExplore: state => {
          const t = performance.now(), dt = Math.min(0.1, (t - last) / 1000);
          last = t;
          s.listen(state.position.x, state.position.z, state.yaw);
          body?.update(true);
          life.current?.update(dt);
        },
      });
      office.current = o;
      const built = await o.built.then(() => true, () => false);
      if (cancelled) return;
      // after the office, so they don't slow it down
      stopKeeping = keepAll(() => [...(wanted.current ? FILES[wanted.current] : []), ...SHORT_FIRST.flatMap(n => FILES[n])], setStored);
      if (!built) return;
      life.current = createLife(o.scene, fonts.mono);
      body = createBodyWatch(() => o.body, { step: () => s.play("step"), sit: () => s.play("chair"), rise: () => s.standUp() });
    }, 0);
    const pending = timers.current;
    return () => {
      cancelled = true;
      clearTimeout(t);
      stopKeeping();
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
        if (right.length === 8) play("open"); else sound.current?.answer(Array.from(CODE, (_, i) => right.includes(i)));
      });
    }
    later(12, () => setCells(null));
  }

  const changed = NAMES.some(n => picks[n] !== CHOSEN[n]), total = NAMES.reduce((n, k) => n + (kept[k]?.length ?? 0), 0);
  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <div ref={host} className="absolute inset-0" aria-hidden="true" />
      {seat === "walking" && near && <div className="text-ph" style={PROMPT}>[E] SIT DOWN</div>}
      <aside className="bg-crt text-ph" style={PANEL}>
        <p>{awake ? "Click the office to walk. Esc: mouse back." : "Click anywhere to turn the sound on."}</p>

        <nav aria-label="Sounds" style={ROW}>
          <button type="button" aria-current={!tab || undefined} className={tab ? "hover:text-ph-hi" : "inverse"} style={TAB} onClick={() => setTab(null)}>my picks</button>
          {TABS.map(n => (
            <button key={n} type="button" aria-current={n === tab || undefined} className={n === tab ? "inverse" : "text-ph-dim hover:text-ph-hi"} style={TAB} onClick={() => { setTab(n); wanted.current = n; void sound.current?.prefetch(n, LISTS[n].slice(0, 4)); }}>
              {SOUNDS[n].label}
            </button>
          ))}
        </nav>

        <div style={{ ...ROW, justifyContent: "space-between" }}>
          <span className="text-ph-dim">{tab ? `${rows.length} to hear, ${kept[tab]?.length ?? 0} kept` : "what plays now: click one to hear it"}</span>
          {tab ? <Button onClick={() => silence(tab)} disabled={!picks[tab]}>silent</Button> : changed && <Button onClick={reset}>back to my picks</Button>}
        </div>

        <ul ref={list} onKeyDown={onListKey} style={LIST}>
          {rows.map(({ name, c }) => {
            const on = !!tab && picks[name] === c.id, keptOne = !!kept[name]?.includes(c.id);
            return (
              <li key={name + c.id} style={{ display: "flex" }}>
                <button type="button" aria-label={`keep ${c.name}`} aria-pressed={keptOne} className={keptOne ? "text-ph-hi" : "text-ph-faint hover:text-ph-hi"} style={STAR} onClick={() => keep(name, c.id)}>*</button>
                <button type="button" data-id={c.id} aria-pressed={on} title={c.by ? `${c.name}, by ${c.by}` : c.name} className={on ? "inverse" : "hover:text-ph-hi"} style={ITEM} onClick={() => pick(name, c)}>
                  <span style={NAME}>{c.name}</span>
                  <span className={on ? "" : "text-ph-dim"}>
                    {loading === c.id ? "loading" : broken.includes(c.id) ? "won't load" : !tab ? SOUNDS[name].label : c.url ? `${thousands(c.downloads ?? 0)} dl  ${c.stars?.toFixed(1)}/5` : "first set"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="text-ph-dim">Up/Down: hear the next one. Space: keep it.</p>
        {stored !== null && <p className="text-ph-dim">{stored} of {TOTAL} sounds downloaded</p>}
        {!FOUND && <p className="text-ph-dim">Only the first set so far: the rest needs scripts/find-sounds.mjs.</p>}

        <div style={ROW}>
          <Button onClick={breakIn} disabled={!!cells}>play a break-in</Button>
          <Button onClick={() => void copy()} disabled={!total}>{copied ? "copied" : `copy the ${total} kept`}</Button>
        </div>
        {cells && (
          <p aria-hidden="true" style={{ whiteSpace: "pre", paddingLeft: "1ch" }}>
            {Array.from(CODE, (c, i) => <span key={i} className={cells.includes(i) ? "text-ph-hi" : "text-ph-faint"}>{cells.includes(i) ? c : "_"} </span>)}
          </p>
        )}
        <div style={ROW}>
          <Button onClick={() => life.current?.flicker()}>light flickers</Button>
          <Button onClick={() => life.current?.say("hello?", "is anyone", "still here")}>ADAM writes</Button>
          <Button onClick={() => sound.current?.phone()}>phone rings</Button>
        </div>

        <label className="text-ph-dim" style={{ display: "flex", gap: "1ch", alignItems: "center" }}>
          Volume
          <input type="range" min={0} max={100} value={volume} style={{ flex: 1, accentColor: "#6dff8e" }} onPointerUp={e => e.currentTarget.blur()}
            onChange={e => { const v = Number(e.target.value); setVolume(v); sound.current?.setVolume(v / 100); }} />
        </label>
      </aside>
    </div>
  );
}

// inline styles: a development page, and new utility classes can be missing from the cached CSS
const PANEL: CSSProperties = {
  position: "absolute", right: 12, top: 12, bottom: 12, width: 440, zIndex: 20, overflow: "hidden",
  padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10, fontFamily: "var(--font-vt323), monospace", fontSize: 20, lineHeight: 1.2,
};
const ROW: CSSProperties = { display: "flex", flexWrap: "wrap" };
const TAB: CSSProperties = { padding: "0 0.7ch", cursor: "pointer" };
const LIST: CSSProperties = { flex: 1, minHeight: 80, overflowY: "auto" };
const STAR: CSSProperties = { width: "2.5ch", flex: "none", cursor: "pointer" };
const ITEM: CSSProperties = { flex: 1, minWidth: 0, display: "flex", gap: "1ch", justifyContent: "space-between", padding: "0 0.7ch", cursor: "pointer", whiteSpace: "pre", outline: "none" };
const NAME: CSSProperties = { overflow: "hidden", textOverflow: "ellipsis" };
const PROMPT: CSSProperties = {
  position: "absolute", left: "50%", bottom: 24, transform: "translateX(-50%)", pointerEvents: "none",
  font: "22px/1.2 var(--font-vt323), monospace", textShadow: "0 1px 3px rgb(0 0 0 / 0.9)",
};
