"use client";

import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { crewMember } from "@/lib/crew/roster";
import { createHeist, type Heist } from "@/lib/game/heist";
import type { MonitorHandle } from "@/lib/game/monitor";
import { roomsFor } from "@/lib/game/tasks";
import { createHandLock, type HandLock } from "@/lib/heist/handLock";
import type { DemoRoom } from "@/lib/heist/protocol";
import { ROOM_NAMES } from "@/lib/heist/settings";
import type { SeatState } from "@/lib/office/engine";
import { paintPage } from "@/lib/office/pagePicture";
import type { Place } from "@/lib/office/standby";
import type { Part } from "@/lib/prologue/story";
import HandLockHud from "./HandLockHud";
import { whenIdle } from "@/lib/slice";
import { clearCode, loadPlayer, savePlayer, START_FILE } from "@/lib/storage";

// the CTF and its code editor (~130 KB): downloaded ahead on the pages before this one (lib/preload.ts), and
// not in the way of the office when this page is opened directly
const Game = lazy(() => import("@/components/game/Game"));
const StartDesk = lazy(() => import("./StartDesk"));

const DEV = process.env.NODE_ENV !== "production";
/** on the display of the lock AlgoBot is connected to */
const BOT = "ALGOBOT";

/** One game: what the team has done so far, the rooms they play, and those rooms' locks for whoever tries one by hand. */
interface Play { heist: Heist; rooms: readonly DemoRoom[]; locks: (HandLock | null)[] }
/** what E does where you stand */
const DOES = { pc: "[E] USE PC", lock: "[E] TRY THE LOCK", ride: "[E] ELEVATOR" } as const;

/**
 * /play: the prologue (lib/prologue), then the game, all in one office. The film plays by itself; its last shot
 * ends behind you and from there you walk: to your PC, where E sits you down, the camera comes over your
 * shoulder into the monitor, and the page laid on the glass grows to fill the window. F9 stands you back up.
 * The rooms behind the office are part of the same map (lib/game): you can walk into them, and try their locks by hand.
 * On the PC is StartDesk until AlgoBot has left for the rooms, then the CTF. The page's layer is placed by the
 * engine (see lib/office/sitting.ts); while you walk around, the monitor shows a picture of the same page
 * (lib/office/pagePicture.ts), as you left it.
 * The film plays once after /crew: a reload goes on from where you were. Holding Tab skips it.
 * three.js loads on demand after the page shows. Coming from home, join and crew, the office is already
 * built and compiled, its people in it (lib/office/standby.ts, components/useStandby.ts), and simply moves onto this page.
 */
export default function PlayScreen() {
  const host = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  // where the office's canvas goes while you sit, and a still of the same picture under it: on the first page, and on the CTF's
  const feed = useRef<HTMLDivElement>(null), gameFeed = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLCanvasElement>(null), gameStill = useRef<HTMLCanvasElement>(null);
  const place = useRef<Place | null>(null);
  const [{ part, film }, setStory] = useState<{ part: Part; film: boolean }>({ part: "happy", film: true });
  const [near, setNear] = useState<keyof typeof DOES | null>(null);
  const [game, setGame] = useState<Play | null>(null);
  const [lock, setLock] = useState<number | null>(null);      // the lock you are typing on by hand (rooms 0-3)
  /** the rooms' cameras and AlgoBot, for the CTF (null until the office is built) */
  const [monitor] = useState(() => ({ get current(): MonitorHandle | null { return place.current?.office.rooms?.monitor ?? null; } }));
  const [thirsty, setThirsty] = useState(false);   // by the water cooler
  const [seat, setSeat] = useState<SeatState>("walking");
  const [shown, setShown] = useState(false);
  // What is on the PC. desk: the office's own camera and the first program. static: AlgoBot has left it, and the CTF
  // mounts, hidden. game: the CTF; it stays mounted, keeping its progress. null: nothing yet.
  const [screen, setScreen] = useState<"desk" | "static" | "game" | null>(null);
  const [page1] = useState(gate);                    // opens when the CTF's page is all there
  const [ready, setReady] = useState(false);       // the office is on screen, fading in
  const [slow, setSlow] = useState(false);         // it is taking a while
  const [visit, setVisit] = useState(0);           // Next keeps a page you leave, with its state: back here is a new visit
  const [holding, setHolding] = useState(false);   // Tab is down, to skip the film

  /** the office's canvas back where it was, before anyone sees the office again */
  const giveBack = useCallback(() => {
    if (!host.current || !place.current) return;
    place.current.story()?.watch(false);
    place.current.office.adopt(host.current);
  }, []);

  // Back here to play from the start: the last game goes first. Only Next bringing the page back runs this with a
  // game still in it.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useLayoutEffect(() => { if (loadPlayer()?.story !== "rooms") setScreen(null); }, []);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    const player = loadPlayer(), me = crewMember(player?.character);     // who you picked on /crew
    const hash = DEV ? location.hash.slice(1).split("-") : [];           // development: #fired starts there, #fired-team with a team
    const from = (hash[0] as Part) || player?.story || "happy", team = hash[1] === "team" || !!player?.team;
    const started = from === "office" || from === "rooms", rooms = roomsFor(player?.event);
    // a room the host left out has no lock to open; development: #rooms-open opens them all
    const opened = ROOM_NAMES.map((_, cam) => hash[1] === "open" || !rooms.some(r => r.cam === cam) || (started && !!player?.opened?.includes(cam)));
    const heist = createHeist({ opened, robot: from === "rooms" ? player?.robot || 1 : 0, connected: player?.connected }, s => {
      const p = loadPlayer();
      if (p) savePlayer({ ...p, opened: s.opened.flatMap((o, i) => (o ? [i] : [])), robot: s.robot, connected: s.connected });
    });
    let now: Part = from, typing: number | null = null;
    const padOf = (cam: number) => place.current?.office.rooms?.wing.rooms[cam].keypad, his = new Set<number>();
    /** A keypad nobody types on by hand: the light it should have, and AlgoBot's name on it while he is connected. */
    function dress(cam: number) {
      const pad = padOf(cam), s = heist.state, connected = s.connected && s.robot === cam + 1;
      if (!pad || cam === typing) return;
      if (connected) { his.add(cam); pad.show(BOT, Array.from(BOT, () => true)); } else if (his.delete(cam)) pad.show("");
      pad.light(s.opened[cam] ? "open" : connected ? "busy" : "locked");
    }
    const unsubscribe = heist.subscribe(s => {
      place.current?.office.rooms?.setOpened(s.opened);
      ROOM_NAMES.forEach((_, cam) => dress(cam));
    });
    if (DEV) Object.assign(window, { __heist: heist });        // to play the teammate: __heist.connect(false, "sara")
    const locks = ROOM_NAMES.map((_, cam) => {
      const room = rooms.find(r => r.cam === cam);
      if (!room?.spec.lock) return null;
      const l = createHandLock(room.spec.lock, room.spec.sticky);
      return {
        spec: l.spec,
        get view() { return l.view; },
        check(guess: string) {
          const v = l.check(guess);
          if (v.alarm) place.current?.office.rooms?.alarm(cam);
          return v;
        },
      };
    });

    function onState(s: { part: Part; film: boolean }) {
      now = s.part;
      setStory(s);
      if (s.film || (now !== "office" && now !== "rooms")) return;
      const p = loadPlayer();
      if (p && p.story !== now) savePlayer({ ...p, story: now });
      // he has left the office (told in the middle of a frame: let it finish)
      if (now === "rooms") setTimeout(() => { giveBack(); setScreen(s => (s === "desk" ? "static" : s)); }, 0);
    }

    // the office built in the background on the way here, or a new one; three.js loads on demand. One task later, so
    // React's development double effect (mount, unmount, mount) can't take the waiting office and throw it away.
    const t = setTimeout(async () => {
      const { openOffice } = await import("@/lib/office/standby");
      if (cancelled) return;
      if (page.current) page.current.style.visibility = "hidden";       // left while seated, it still covers the window
      setVisit(v => v + 1);
      setStory({ part: from, film: true });
      setSeat("walking");
      setNear(null);
      setLock(null);
      setGame({ heist, rooms, locks });
      setThirsty(false);
      setShown(false);
      setReady(false);
      setSlow(false);
      setScreen(from !== "rooms" ? "desk" : "game");
      if (from !== "rooms" && from !== "office") clearCode(START_FILE);
      const o = await openOffice(el, { id: me.id, female: me.female }, {
        overlay: page.current,
        paintPage: (g, w, h) => {
          if (now === "happy" || now === "adam" || now === "fired") { paintWork(g, w, h); return; }
          if (now === "rooms") { if (gameStill.current) place.current?.office.rooms?.still(gameStill.current); }
          else if (still.current) place.current?.story()?.still(still.current);
          if (page.current?.firstElementChild) paintPage(page.current, g, w, h);
        },
        pageReady: from === "rooms" ? page1.opened : undefined,
        onPrompt: setNear,
        onLock: room => {
          setLock(room);
          const left = typing;
          typing = room;
          if (room !== null) padOf(room)?.light("busy");
          else if (left !== null) dress(left);
        },
        onCooler: setThirsty,
        onSeat: setSeat,
        onScreen: setShown,
        onRise: giveBack,
        onReady: () => setReady(true),
      }, {
        from, team, onState, robot: heist.state.robot, first: rooms[0].cam + 1, onRobot: room => heist.move(room), onLink: on => heist.connect(on),
        onFeed: () => { for (const f of [feed, gameFeed]) fade(f.current, "1"); },
      });
      if (cancelled) { o.dispose(); return; }
      place.current = o;
      void o.office.built.then(() => {
        o.office.rooms?.setOpened(heist.state.opened, true);
        ROOM_NAMES.forEach((_, cam) => dress(cam));
        o.office.rooms?.monitor.show(Math.max(0, heist.state.robot - 1), []);
      }, () => {});
    }, 0);
    const late = setTimeout(() => setSlow(true), 1500);
    return () => {
      cancelled = true;
      clearTimeout(t);
      clearTimeout(late);
      unsubscribe();
      place.current?.dispose();
      place.current = null;
    };
  }, [page1, giveBack]);

  // your monitor: your own work until everyone is gone, then the page as it is now. Once more when the film is over:
  // skipped, its part changes while the room is still full.
  const paint = useCallback(() => place.current?.office.refreshScreen(), []);
  useEffect(() => { if (ready) paint(); }, [ready, part, film, screen, paint]);
  const onGame = useCallback(() => {
    page1.open();
    setScreen("game");
    paint();
  }, [page1, paint]);

  // with the office on screen, Python downloads in the background (it is needed once you sit down)
  useEffect(() => {
    if (!ready) return;
    return whenIdle(() => void import("@/lib/preload").then(p => p.preloadPython()), 4000);
  }, [ready]);

  // Seated: type straight away. The office's own canvas moves into the page, as the picture of the security cameras:
  // the office's on the first page, the rooms' on the CTF's.
  useEffect(() => {
    if (seat !== "seated") return;
    const to = screen === "desk" ? feed.current : screen === "game" ? gameFeed.current : null;
    if (!to || !place.current) return;
    fade(to, "0");                                   // until its first picture; the still is under it
    place.current.story()?.watch(true);
    place.current.office.adopt(to);
    if (screen === "game") page.current?.querySelector<HTMLElement>(".cm-content")?.focus();
  }, [seat, screen]);

  // Tab, held down, skips the film. Let go too early, or gone to another window, and it plays on.
  useEffect(() => {
    if (seat !== "walking") return;                  // in the editor, Tab indents
    let t: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => { clearTimeout(t); t = undefined; setHolding(false); };
    const onDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.ctrlKey || e.metaKey || e.altKey) return;
      // still down after the film, it would move the focus out of the page, and WASD with it
      if (film || e.repeat) e.preventDefault();
      if (!film || !ready || t) return;
      setHolding(true);
      t = setTimeout(() => place.current?.story()?.skip(true), HOLD_MS);
    };
    const onUp = (e: KeyboardEvent) => { if (e.key === "Tab") cancel(); };
    addEventListener("keydown", onDown);
    addEventListener("keyup", onUp);
    addEventListener("blur", cancel);
    return () => {
      cancel();
      removeEventListener("keydown", onDown);
      removeEventListener("keyup", onUp);
      removeEventListener("blur", cancel);
    };
  }, [film, ready, seat]);

  // development: Enter goes on to the next chapter
  useEffect(() => {
    if (!DEV || !film) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Enter" && !e.repeat) place.current?.story()?.skip(); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [film]);

  const walking = seat === "walking" && !film && lock === null, leave = () => place.current?.office.stand();
  const typed = lock !== null && game?.rooms.find(r => r.cam === lock), hand = lock !== null && game?.locks[lock];
  const pad = () => (lock === null ? undefined : place.current?.office.rooms?.wing.rooms[lock].keypad);
  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <div ref={host} className="absolute inset-0" aria-hidden="true" />
      {slow && !ready && <p style={LOADING}>loading the office ...</p>}
      {[{ top: 0 }, { bottom: 0 }].map((side, i) => <div key={i} aria-hidden="true" style={{ ...BAR, ...side, height: ready && film ? "9vh" : 0 }} />)}
      {/* in the lower black bar; it lights up from the left while you hold */}
      {ready && film && (
        <p style={SKIP}>
          {SKIP_TEXT}
          <span aria-hidden="true" style={{ ...LIT, clipPath: `inset(0 ${holding ? 0 : 100}% 0 0)`, transition: `clip-path ${holding ? HOLD_MS : 150}ms linear` }}>{SKIP_TEXT}</span>
        </p>
      )}
      {walking && <div style={HINT}>Click to look around · WASD move · Shift run</div>}
      {/* what to do; at the PC, the key that does it */}
      {walking && <p style={PROMPT}>{near ? DOES[near] : thirsty ? "[E] DRINK WATER" : "Get AlgoBot into ADAM's vault from your PC."}</p>}
      {/* close up at a lock: type on it by hand. A click must not take the mouse for looking around: Esc would only free it */}
      {lock !== null && <div className="absolute inset-0" />}
      {typed && hand && (
        <HandLockHud
          key={`${visit}:${lock}`} name={typed.name} brief={typed.byHand} spec={typed.spec} lock={hand}
          onPress={ch => pad()?.press(ch)} onText={(text, right) => pad()?.show(text, right)}
          onOpen={() => { game?.heist.open(typed.cam); place.current?.office.rooms?.leave(); }}
          onAlarm={() => place.current?.office.rooms?.alarm(null)}
          onLeave={() => place.current?.office.rooms?.leave()}
        />
      )}
      {/* the engine moves this onto the monitor's glass and back, and owns its inert from then on */}
      <div ref={page} style={PAGE} inert>
        {(screen === "desk" || screen === "static") && (
          <Suspense fallback={null}>
            <StartDesk
              key={visit} active={shown && seat === "seated"} signal={screen === "desk"} feed={feed} still={still}
              perform={c => place.current?.story()?.send(c) ?? Promise.resolve()} onType={() => place.current?.story()?.typed()}
              onLeave={leave} onReady={paint}
            />
          </Suspense>
        )}
        {game && (screen === "static" || screen === "game") && (
          <div style={{ position: "absolute", inset: 0, visibility: screen === "game" ? undefined : "hidden" }}>
            <Suspense fallback={null}>
              <Game
                key={visit} active={shown && screen === "game"} rooms={game.rooms} heist={game.heist} monitor={monitor}
                feed={gameFeed} still={gameStill} onLeave={leave} onReady={onGame}
              />
            </Suspense>
          </div>
        )}
      </div>
    </div>
  );
}

const fade = (el: HTMLElement | null, opacity: string) => { if (el) el.style.opacity = opacity; };

/** Something to wait for, and what ends the wait. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>(resolve => { open = resolve; });
  return { opened, open: () => open() };
}

const WORK = ["# invoice_report.py", "", "def total(invoices):", "    s = 0", "    for inv in invoices:", "        s += inv.amount", "    return s", "", "print(total(load(\"march.csv\")))"];
/** what you were working on, before all this */
function paintWork(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = "#061008"; g.fillRect(0, 0, w, h);
  g.font = `${h * 0.066}px ${getComputedStyle(document.documentElement).getPropertyValue("--font-vt323")}`; g.textBaseline = "top";
  WORK.forEach((l, i) => { g.fillStyle = l.startsWith("#") ? "#2e8a47" : "#6dff8e"; g.fillText(l, w * 0.05, h * (0.08 + i * 0.08)); });
}

/** how long Tab is held to skip the film */
const HOLD_MS = 1000;
const SKIP_TEXT = "HOLD [TAB] TO SKIP";

// a throwaway overlay, so plain inline styles (like FreecamHud)
const HINT: CSSProperties = {
  position: "absolute", left: 24, bottom: 24, maxWidth: "calc(50% - 224px)", pointerEvents: "none",     // in a narrow window it wraps, clear of PROMPT
  color: "rgb(255 255 255 / 0.6)", font: "12px/20px ui-monospace, Consolas, monospace",
};
const GREEN: CSSProperties = {
  position: "absolute", pointerEvents: "none", margin: 0,
  color: "#6dff8e", font: "22px/1.2 var(--font-vt323), monospace", textShadow: "0 1px 3px rgb(0 0 0 / 0.9)",
};
const PROMPT: CSSProperties = { ...GREEN, left: "50%", bottom: 24, transform: "translateX(-50%)", whiteSpace: "nowrap" };
const LOADING: CSSProperties = { ...GREEN, inset: 0, display: "grid", placeItems: "center", color: "#2e8a47" };
const SKIP: CSSProperties = { ...GREEN, right: 24, bottom: "4.5vh", transform: "translateY(50%)", whiteSpace: "nowrap", color: "#2e8a47" };
const LIT: CSSProperties = { position: "absolute", inset: 0, color: "#d4ffdd" };
/** the film's black bars */
const BAR: CSSProperties = { position: "absolute", left: 0, right: 0, background: "#000", transition: "height .5s ease", pointerEvents: "none" };
const PAGE: CSSProperties = { position: "fixed", left: 0, top: 0, width: "100%", height: "100%", zIndex: 10, visibility: "hidden" };
