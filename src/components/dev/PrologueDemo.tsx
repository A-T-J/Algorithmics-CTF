"use client";

import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Button from "@/components/crt/Button";
import { crewMember } from "@/lib/crew/roster";
import type { OfficeHandle, SeatState } from "@/lib/office/engine";
import { paintPage } from "@/lib/office/pagePicture";
import { casting } from "@/lib/prologue/cast";
import type { Chapter, Story } from "@/lib/prologue/story";
import { clearCode, loadPlayer } from "@/lib/storage";
import PrologueDesk, { FILE } from "./PrologueDesk";

const Game = lazy(() => import("@/components/game/Game"));

const CHAPTERS: [Chapter, string][] = [["happy", "happy office"], ["adam", "ADAM"], ["fired", "the firings"], ["you", "only you"]];
/** #fired starts there, #fired-team with your team */
const fromHash = () => {
  const [c, team] = location.hash.slice(1).split("-");
  return { from: CHAPTERS.find(([id]) => id === c)?.[0] ?? "happy", team: team === "team" };
};

/**
 * /dev/prologue: the story from the happy office to the first room (lib/prologue), played in the real
 * office. It ends in the real game. The panel jumps between chapters. Development only.
 */
export default function PrologueDemo() {
  const [start, setStart] = useState<{ from: Chapter; team: boolean; n: number } | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setStart({ ...fromHash(), n: 0 }), 0);       // the hash is only known in the browser
    return () => clearTimeout(t);
  }, []);
  const again = useCallback((from: Chapter, team: boolean) => setStart(s => ({ from, team, n: (s?.n ?? 0) + 1 })), []);
  return start ? <Play key={start.n} {...start} again={again} /> : <div className="fixed inset-0 bg-black" />;
}

function Play({ from, team, again }: { from: Chapter; team: boolean; again: (from: Chapter, team: boolean) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLCanvasElement>(null);
  const office = useRef<OfficeHandle | null>(null);
  const story = useRef<Story | null>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState({ chapter: from, film: true });
  const [near, setNear] = useState(false);
  const [seat, setSeat] = useState<SeatState>("walking");
  const [shown, setShown] = useState(false);
  // desk: the office's camera on your screen. static: he has left it. game: the first room
  const [screen, setScreen] = useState<"desk" | "static" | "game">("desk");
  const atDesk = useRef(true), chapterNow = useRef<Chapter>(from);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    clearCode(FILE);
    // one task later, so React's development double effect doesn't build the office twice
    const t = setTimeout(async () => {
      const [{ createOffice }, fontsModule, { createStory }] = await Promise.all([
        import("@/lib/office/engine"), import("@/lib/office/fonts"), import("@/lib/prologue/story"),
      ]);
      const fonts = fontsModule.officeFonts();
      await fontsModule.loadOfficeFonts(fonts);
      if (cancelled) return;
      const me = crewMember(loadPlayer()?.character), { seats, staff } = casting(me.id);
      const o = createOffice(el, {
        fonts, explore: true, interact: true, fly: false, crew: { id: me.id, female: me.female },
        reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
        overlay: page.current,
        story: {
          staff,
          play: stage => {
            const s = createStory(stage, { seats, team, from, onState: setState, onFeed: () => { if (feed.current) feed.current.style.opacity = "1"; } });
            story.current = s;
            return s.story;
          },
        },
        onPrompt: setNear,
        onSeat: setSeat,
        onScreen: setShown,
        onReady: () => setReady(true),
        paintPage: (g, w, h) => {
          if (chapterNow.current !== "you") { paintWork(g, w, h, fonts.mono); return; }
          if (atDesk.current && still.current) story.current?.still(still.current);
          if (page.current?.firstElementChild) paintPage(page.current, g, w, h);
        },
      });
      office.current = o;
      if (process.env.NODE_ENV !== "production") Object.assign(window, { __story: () => story.current });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
      office.current?.dispose();
      office.current = story.current = null;
    };
  }, [from, team]);

  // your monitor: your own work, until the last chapter; then the office as it is now
  const { chapter, film } = state;
  useEffect(() => {
    chapterNow.current = chapter;
    if (ready) office.current?.refreshScreen();
  }, [ready, chapter]);

  // seated: the office's own canvas moves into the page, as the picture of its security camera
  useEffect(() => {
    if (seat !== "seated") return;
    if (!atDesk.current || !feed.current) { page.current?.querySelector<HTMLElement>(".cm-content")?.focus(); return; }
    feed.current.style.opacity = "0";                // until its first picture; the still is under it
    story.current?.watch(true);
    office.current?.adopt(feed.current);
    void import("@/lib/game/standby").then(m => m.prepareMonitor()).catch(() => {});   // the four cameras, built while you type
  }, [seat]);

  /** the canvas back where it was, before anyone sees the office again */
  const home = useCallback(() => {
    if (!atDesk.current || !host.current) return;
    story.current?.watch(false);
    office.current?.adopt(host.current);
  }, []);

  const gone = useCallback(() => {
    home();
    atDesk.current = false;
    setScreen("static");
  }, [home]);

  useEffect(() => {
    if (seat !== "walking") return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Enter" && !e.repeat) { e.preventDefault(); story.current?.skip(); } };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [seat]);

  /** the panel must not keep the keyboard: E and WASD belong to the office */
  const letGo = () => setTimeout(() => (document.activeElement as HTMLElement | null)?.blur(), 0);
  const walking = seat === "walking";

  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <div ref={host} className="absolute inset-0" aria-hidden="true" />
      {!ready && <p className="text-ph-dim" style={{ ...TEXT, inset: 0, display: "grid", placeItems: "center" }}>loading the office ...</p>}
      {[{ top: 0 }, { bottom: 0 }].map((side, i) => <div key={i} aria-hidden="true" style={{ ...BAR, ...side, height: ready && film ? "9vh" : 0 }} />)}
      {screen === "game" && walking && near && <p className="text-ph" style={{ ...TEXT, left: 0, right: 0, bottom: 24, textAlign: "center" }}>[E] USE PC</p>}

      {walking && (
        <aside className="bg-crt text-ph" style={PANEL} onClick={letGo}>
          {CHAPTERS.map(([id, name], i) => (
            <button key={id} type="button" className={`px-[1ch] ${id === chapter ? "inverse" : "text-ph-dim hover:text-ph"}`} style={{ cursor: "pointer" }} onClick={() => story.current?.go(id)}>
              {i + 1} {name}
            </button>
          ))}
          <span className="text-ph-dim" style={{ padding: "0 1ch" }}>Enter: next</span>
          <Button onClick={() => again(chapter, !team)}>{team ? "team of 3" : "solo"}</Button>
        </aside>
      )}

      {/* the engine moves this onto the monitor's glass and back, and owns its inert from then on */}
      <div ref={page} style={PAGE} inert>
        {screen !== "game" && (
          <PrologueDesk active={shown && seat === "seated"} signal={screen === "desk"} feed={feed} still={still} perform={c => story.current?.send(c) ?? Promise.resolve()} onType={() => story.current?.typed()} onGone={gone} />
        )}
        {screen !== "desk" && (
          <div style={{ position: "absolute", inset: 0, visibility: screen === "game" ? undefined : "hidden" }}>
            <Suspense fallback={null}><Game active={shown} onLeave={() => office.current?.stand()} onReady={() => setScreen("game")} /></Suspense>
          </div>
        )}
      </div>
    </div>
  );
}

const WORK = ["# invoice_report.py", "", "def total(invoices):", "    s = 0", "    for inv in invoices:", "        s += inv.amount", "    return s", "", "print(total(load(\"march.csv\")))"];
/** what you were working on, before all this */
function paintWork(g: CanvasRenderingContext2D, w: number, h: number, font: string) {
  g.fillStyle = "#061008"; g.fillRect(0, 0, w, h);
  g.font = `${h * 0.066}px ${font}`; g.textBaseline = "top";
  WORK.forEach((l, i) => { g.fillStyle = l.startsWith("#") ? "#2e8a47" : "#6dff8e"; g.fillText(l, w * 0.05, h * (0.08 + i * 0.08)); });
}

// inline styles: a development page, and new utility classes can be missing from the cached CSS
const TEXT: CSSProperties = { position: "absolute", pointerEvents: "none", font: "22px/1.2 var(--font-vt323), monospace", textShadow: "0 1px 3px rgb(0 0 0 / 0.9)" };
const BAR: CSSProperties = { position: "absolute", left: 0, right: 0, background: "#000", transition: "height .5s ease", pointerEvents: "none" };
const PANEL: CSSProperties = {
  position: "absolute", right: 12, top: 12, zIndex: 20, padding: "8px 10px", display: "grid", justifyItems: "start", gap: 2,
  font: "18px/1.2 var(--font-vt323), monospace", opacity: 0.85,
};
const PAGE: CSSProperties = { position: "fixed", left: 0, top: 0, width: "100%", height: "100%", zIndex: 10, visibility: "hidden" };
