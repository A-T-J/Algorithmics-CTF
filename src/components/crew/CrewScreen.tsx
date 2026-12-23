"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import KeyBar, { type KeyHint } from "@/components/crt/KeyBar";
import Panel from "@/components/crt/Panel";
import Screen from "@/components/crt/Screen";
import { useWarmUp } from "@/components/useWarmUp";
import { avatarUrl, matches, ROSTER, type Recruit } from "@/lib/crew/roster";
import type { Stage } from "@/lib/crew/stage";
import { whenIdle } from "@/lib/slice";
import { savePlayer, usePlayer } from "@/lib/storage";
import s from "./CrewScreen.module.css";

/**
 * /crew, after joining: who are you? Artificialslop's fired staff as a directory listing; type to
 * filter, arrows to pick, Enter to log in as them. The preview renders them in terminal green.
 * Ported from dev/character-select/03-terminal.html; logging in goes on to the office.
 * Meanwhile the office (and the CTF's cameras) build in the background, so /play opens at once.
 */
const pad2 = (n: number) => String(n).padStart(2, "0");
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const Cursor = () => <span className={s.cursor}>&nbsp;</span>;

export default function CrewScreen() {
  const router = useRouter();
  useWarmUp();                                     // in case they came straight here
  const player = usePlayer();
  const [query, setQuery] = useState("");
  const view = useMemo(() => ROSTER.filter(p => matches(p, query)), [query]);
  const [picked, setPicked] = useState<string | null>(null);   // the selected crew member's id
  const [log, setLog] = useState<ReactNode[] | null>(null);    // the login lines; null while choosing
  const [who, setWho] = useState<string | null>(null);         // logged in as
  const [osd, setOsd] = useState("");
  const feed = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const loginRun = useRef(0);

  // the selection survives filtering when it can; otherwise the first match. Starts on your last pick.
  const sel = Math.max(0, view.findIndex(p => p.id === (picked ?? player?.character)));
  const current: Recruit | undefined = view[sel];
  const mode = log ? "login" : "list";

  /* ---------- the 3D preview (three.js loads after the list shows) ---------- */
  const shownId = useRef<string | null>(null);
  useEffect(() => {
    const el = feed.current;
    if (!el) return;
    let cancelled = false;
    import("@/lib/crew/stage").then(({ createStage }) => {
      if (cancelled) return;
      stage.current = createStage(el, { onOsd: setOsd });
      stage.current.show(shownId.current);
    });
    return () => { cancelled = true; stage.current?.dispose(); stage.current = null; };
  }, []);
  useEffect(() => {
    shownId.current = current?.id ?? null;
    stage.current?.show(shownId.current);
  }, [current?.id]);

  // the people next to the selection download in the background, so moving through the list is instant
  useEffect(() => {
    const near = [sel + 1, sel - 1, sel + 2].map(i => view[i]).filter(Boolean).map(p => avatarUrl(p.id));
    if (!near.length) return;
    const t = setTimeout(() => void import("@/lib/preload").then(m => m.warm(near)), 600);
    return () => clearTimeout(t);
  }, [sel, view]);

  /* ---------- the office, built in the background for /play (lib/office/standby.ts) ---------- */
  useEffect(() => {
    let cancelled = false, started = false;
    // once the list and the preview are up; the cameras after the office, so they don't compete
    const cancelIdle = whenIdle(() => {
      started = true;
      import("@/lib/office/standby")
        .then(({ prepareOffice }) => { if (!cancelled) return prepareOffice(); })
        .then(() => import("@/lib/game/standby"))
        .then(({ prepareMonitor }) => { if (!cancelled) return prepareMonitor(); })
        .catch(() => {});                          // thrown away, or failed: /play builds its own
    }, 1500);
    return () => {
      cancelled = true;
      cancelIdle();
      if (!started) return;
      void import("@/lib/office/standby").then(m => m.releaseOffice());
      void import("@/lib/game/standby").then(m => m.releaseMonitor());
    };
  }, []);

  useEffect(() => { rows.current?.children[sel]?.scrollIntoView?.({ block: "nearest" }); }, [sel, mode]);

  /* ---------- actions ---------- */
  const move = (to: number) => {
    if (!view.length) return;
    setPicked(view[Math.max(0, Math.min(view.length - 1, to))].id);
  };

  async function confirm() {
    const p = current;
    if (!p || log) return;
    const run = ++loginRun.current;
    stage.current?.wave();
    // your avatar loads into the waiting office while the login lines type out
    void import("@/lib/office/standby").then(m => m.prepareCrew({ id: p.id, female: p.female }));
    const lines: [ReactNode, number][] = [
      [<span key="su"><span className={s.prompt}>$</span> su {p.handle}</span>, 350],
      ["password: ********", 500],
      ["authenticating ... ok", 450],
      [`profile: ${p.name}, ${p.role} (terminated)`, 350],
      [`fired for: ${p.fired}`, 450],
      ["note: ADAM does not know you are here", 600],
      [<span key="ok" className={s.ok}>logged in as {p.handle}</span>, 0],
    ];
    const out: ReactNode[] = [];
    for (const [line, wait] of lines) {
      if (run !== loginRun.current) return;
      out.push(line);
      setLog([...out]);
      if (wait) await sleep(wait);
    }
    if (run !== loginRun.current) return;
    setWho(p.handle);
    await sleep(900);                              // a beat to read it, then into the office
    if (run !== loginRun.current) return;
    savePlayer({ ...(player ?? { name: p.name, team: null, event: "" }), character: p.id });
    router.push("/play");
  }
  // leaving the page (Back) cancels a login in progress, so it can't pull you into the office
  useEffect(() => () => { loginRun.current++; }, []);

  function logout() {
    loginRun.current++;
    setLog(null);
    setWho(null);
  }

  // the latest state for the key handler, which is added once
  const keys = useRef({ view, sel, mode, query, move });
  useEffect(() => { keys.current = { view, sel, mode, query, move }; });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Enter, Esc and Tab belong to the key bar (it runs first); this takes the rest
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const { view, sel, mode, query, move } = keys.current;
      if (mode === "login") return;
      const k = e.key;
      if (k === "ArrowDown") { e.preventDefault(); move(sel + 1); }
      else if (k === "ArrowUp") { e.preventDefault(); move(sel - 1); }
      else if (k === "PageDown") { e.preventDefault(); move(sel + 10); }
      else if (k === "PageUp") { e.preventDefault(); move(sel - 10); }
      else if (k === "Home") { e.preventDefault(); move(0); }
      else if (k === "End") { e.preventDefault(); move(view.length - 1); }
      else if (k === "Backspace") { e.preventDefault(); if (query) setQuery(query.slice(0, -1)); }
      else if (k.length === 1 && /[ -~]/.test(k)) {
        e.preventDefault();
        if (k === " " && !query) return;
        setQuery(query + k.toLowerCase());
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const hints: KeyHint[] = mode === "list"
    ? [
        { key: "↑↓", label: "Select" },
        { key: "PgUp/PgDn", label: "Page", onPress: () => move(sel + 10) },
        { key: "a-z", label: "Filter" },
        { key: "Escape", label: "Clear", onPress: () => setQuery("") },
        { key: "Tab", label: "Wave", onPress: () => stage.current?.wave() },
        { key: "Enter", label: "Confirm", onPress: () => void confirm() },
      ]
    : [
        { key: "Tab", label: "Wave", onPress: () => stage.current?.wave() },
        { key: "Escape", label: "Log out", onPress: logout },
      ];

  return (
    <Screen>
      <header className="inverse flex items-center justify-between px-[1ch] whitespace-pre">
        <h1 className="font-normal"><b className="font-normal tracking-[0.2ch]">ALGO HEIST</b>   who are you?</h1>
        <span>{who ? `${who}   logged in` : "guest   not logged in"}</span>
      </header>

      <main className={s.main}>
        <Panel name="/hr/terminated" active>
          <div className={s.pad}>
            {log ? (
              <pre className={s.log}>
                {log.map((l, i) => <span key={i}>{l}{"\n"}</span>)}
                <span className={s.prompt}>$</span> <Cursor />
              </pre>
            ) : (
              <>
                <div className={s.query}>
                  <span className={s.prompt}>$</span> ls -l /hr/terminated | grep <span className={s.hi}>{query}</span><Cursor />
                  {!query && <span className={s.dim}> # type to filter</span>}
                </div>
                <div className={`${s.row} ${s.head}`}><span>#</span><span>gender</span><span>name</span><span>last role</span><span>fired for</span></div>
                <div className={s.rows} ref={rows} role="listbox" aria-label="Crew">
                  {view.length ? view.map((p, i) => (
                    <div key={p.id} className={`${s.row} ${i === sel ? s.sel : ""}`} aria-selected={i === sel} role="option"
                         onClick={() => (i === sel ? void confirm() : setPicked(p.id))}>
                      <span className={s.n}>{pad2(p.n)}</span><span>{p.gender}</span><span>{p.name}</span><span>{p.role}</span><span>{p.fired}</span>
                    </div>
                  )) : <div className={s.none}>no match. ADAM may have deleted them.</div>}
                </div>
              </>
            )}
          </div>
        </Panel>

        <div className={s.right}>
          <Panel name="preview" active className="bg-black">
            <div className={s.feed} ref={feed} aria-label={current ? `${current.name}, turning; drag to turn` : undefined} />
            {osd && <div className={s.osd}>{osd}</div>}
          </Panel>
          <Panel name={current ? `record ${pad2(current.n)} of ${ROSTER.length}` : "record"}>
            <div className={s.rec}>
              {current ? (
                <>
                  <div className={s.hi}>{current.name}</div>
                  <div className={s.dim}>{current.handle}, {current.role}</div>
                  <div className={s.why}><span className={s.dim}>fired for:</span> {current.fired}</div>
                </>
              ) : <div className={s.hi}>no record</div>}
            </div>
          </Panel>
        </div>
      </main>

      <KeyBar keys={hints}><span className={s.count}>{view.length} of {ROSTER.length}</span></KeyBar>
    </Screen>
  );
}
