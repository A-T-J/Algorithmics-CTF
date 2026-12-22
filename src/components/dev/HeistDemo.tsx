"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import CodeEditor from "@/components/game/CodeEditor";
import KeyBar from "@/components/crt/KeyBar";
import Panel from "@/components/crt/Panel";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import type { MonitorHandle } from "@/lib/game/monitor";
import { completionTheme, heistCompletions } from "@/lib/heist/completions";
import { createDirector, type LockView, type SpeedMode } from "@/lib/heist/director";
import { hintFor } from "@/lib/heist/hints";
import type { RunDone } from "@/lib/heist/protocol";
import { buildRooms, maths, saveSettings, settingsLabel, useSavedSetups, useSettings } from "@/lib/heist/settings";
import * as runner from "@/lib/heist/runner";
import { clearCode, loadCode, saveCode } from "@/lib/storage";
import DemoCamera from "./DemoCamera";
import DemoLockPanel from "./DemoLockPanel";
import SettingsPanel from "./SettingsPanel";

type Kind = "out" | "err" | "say" | "sys" | "cmd";
type Line = { text: string; kind: Kind };
type Phase = "idle" | "running" | "replaying";

const SPEEDS: SpeedMode[] = ["auto", "1x", "max"];
const KIND_CLASS: Record<Kind, string> = { out: "", err: "text-ph-hi", say: "text-ph-dim", sys: "text-ph-dim", cmd: "" };
const MAX_LINES = 1500;

/**
 * Interactive example of the plan (docs/ctf-plan.md): the four camera rooms with a difficulty
 * preset applied, real Python in the browser, and AlgoBot replaying every vault.check().
 */
export default function HeistDemo() {
  const settings = useSettings();
  const saved = useSavedSetups();
  const rooms = useMemo(() => buildRooms(settings), [settings]);
  const [picked, setPicked] = useState(0);
  const current = settings.rooms[picked]?.on ? picked : Math.max(0, settings.rooms.findIndex(r => r.on));
  const room = rooms[current];
  const label = settingsLabel(settings, saved);
  const [editing, setEditing] = useState(false);

  const [lines, setLines] = useState<Line[]>([]);
  const [view, setView] = useState<LockView | null>(null);
  const [cracked, setCracked] = useState<boolean[]>([false, false, false, false]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [speed, setSpeed] = useState<SpeedMode>("auto");
  const [osd, setOsd] = useState("");
  const [say, setSay] = useState("");
  const [python, setPython] = useState("loading");
  const [hints, setHints] = useState(0);
  const [resets, setResets] = useState(0);

  const monitor = useRef<MonitorHandle | null>(null);
  const director = useRef<ReturnType<typeof createDirector> | null>(null);
  const runId = useRef(0);
  const sayTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const outRef = useRef<HTMLPreElement>(null);

  const store = `dev-heist/${room.spec.file}`;
  const extensions = useMemo(
    () => [heistCompletions({ multi: room.spec.multi, words: !!room.spec.words }), completionTheme],
    [room],
  );

  useEffect(() => {
    runner.warmUp();
    const off = runner.onStatus(s => setPython(s.phase === "failed" ? `failed: ${s.detail ?? ""}` : s.phase));
    const runs = runId, timer = sayTimer;           // the same ref objects for the whole life of the page
    return () => { off(); director.current?.dispose(); runs.current++; clearTimeout(timer.current); };
  }, []);

  useEffect(() => {
    const el = outRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  function append(text: string, kind: Kind) {
    setLines(ls => {
      const last = ls[ls.length - 1];
      const next = last && last.kind === kind ? [...ls.slice(0, -1), { text: last.text + text, kind }] : [...ls, { text, kind }];
      return next.length > MAX_LINES ? next.slice(-MAX_LINES) : next;
    });
  }

  function setDoor(open: boolean) {
    setCracked(c => c.map((x, i) => (i === room.cam ? open : x)));
  }

  /** Throw away the current run (a new room, preset, or run). */
  function abandon() {
    runId.current++;
    director.current?.dispose();
    director.current = null;
    if (phase === "running") runner.stop();
    setPhase("idle");
    setOsd("");
    setSay("");
  }

  function summary(done: RunDone) {
    const tries = `${done.checks} ${done.checks === 1 ? "try" : "tries"}`;
    if (done.status === "opened") append(room.spec.multi ? `ALL ${room.spec.locks.length} FLOORS OPEN in ${tries}.\n` : `DOOR OPEN in ${tries}.\n`, "sys");
    else if (done.status === "alarm") append("The code changes on every Run, so press F5 to try again.\n", "sys");
    else if (done.status === "shut") append(`The program ended after ${tries}, and the lock is still shut.\n`, "sys");
    else if (done.status === "stopped") append("Stopped.\n", "sys");
    if (done.error) {
      const hint = hintFor(done.error);
      if (hint) append(`hint: ${hint}\n`, "sys");
    }
  }

  function run() {
    if (phase === "running") { runner.stop(); return; }    // F5 while Python is still going means Stop
    abandon();
    const id = runId.current;
    const live = () => id === runId.current;
    monitor.current?.robot.clear();
    monitor.current?.alarm(false);
    setDoor(false);
    setView(null);
    append(`$ python ${room.spec.file}\n`, "cmd");
    setPhase("running");

    const d = createDirector({
      print: (text, kind) => {
        if (!live()) return;
        if (kind === "say") {
          append(`AlgoBot: ${text}\n`, "say");
          setSay(text);
          clearTimeout(sayTimer.current);
          sayTimer.current = setTimeout(() => setSay(""), 1200 + 50 * text.length);
        } else append(kind === "sys" ? `${text}\n` : text, kind);
      },
      lock: v => { if (live()) setView(v); },
      robot: cmd => (live() && monitor.current ? monitor.current.robot.play(cmd) : Promise.resolve()),
      setRate: r => monitor.current?.robot.setRate(r),
      osd: label => { if (live()) setOsd(label); },
      opened: (_lock, last) => { if (live() && last) setDoor(true); },
      alarm: () => { if (live()) monitor.current?.alarm(true); },
      end: done => {
        if (!live()) return;
        setPhase("idle");
        setOsd("");
        monitor.current?.robot.setRate(1);
        summary(done);
      },
    }, { mode: speed, locks: room.spec.locks.length });
    director.current = d;

    runner.run(loadCode(store) ?? room.starter, room.spec, {
      events: e => { if (live()) d.push(e); },
      done: done => {
        if (!live()) return;
        setPhase(p => (p === "running" ? "replaying" : p));
        d.finish(done);
      },
    });
  }

  function choose(next: number) {
    abandon();
    monitor.current?.alarm(false);
    setPicked(next);
    setCracked([false, false, false, false]);
    setView(null);
    setLines([]);
    setHints(0);
  }

  function load(code: string) {
    saveCode(store, code);
    setResets(n => n + 1);                                 // remount the editor with the example
  }

  function reset() {
    clearCode(store);
    setResets(n => n + 1);
  }

  function hint() {
    if (hints >= room.hints.length) { append("No more hints for this room.\n", "sys"); return; }
    append(`HINT ${hints + 1}: ${room.hints[hints]}\n`, "sys");
    setHints(h => h + 1);
  }

  function cycleSpeed() {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    director.current?.setMode(next);
  }

  const busy = phase !== "idle";

  return (
    <Screen>
      <TitleBar>dev demo: {room.name.toLowerCase()} · {label}</TitleBar>

      <main className="relative grid min-h-0 grid-rows-[auto_1fr] gap-3">
        <div className="flex flex-wrap items-end gap-x-[4ch] gap-y-1">
          <div>
            <p className="text-ph-dim">settings</p>
            <p className="mt-1 whitespace-pre">
              {label}{"  "}
              <button type="button" onClick={() => setEditing(true)} className="cursor-pointer hover:text-ph-hi focus-visible:outline-2 focus-visible:outline-ph">[change (F3)]</button>
            </p>
          </div>
          <fieldset>
            <legend className="text-ph-dim">load an example program</legend>
            <div className="mt-1 flex flex-wrap gap-x-[2ch]">
              {room.solutions.map(s => (
                <button key={s.label} type="button" onClick={() => load(s.code)} className="cursor-pointer whitespace-pre hover:text-ph-hi focus-visible:outline-2 focus-visible:outline-ph">
                  [{s.label}]
                </button>
              ))}
            </div>
          </fieldset>
          <p className="basis-full text-ph-dim">{room.name}: {maths(settings.rooms[current]).lines.at(-1)}</p>
        </div>

        <div className="grid min-h-0 grid-cols-[47fr_53fr] gap-[2ch]">
          <div className="grid min-h-0 grid-rows-[1fr_minmax(110px,30%)] gap-[18px]">
            <Panel name={room.spec.file} active>
              <div className="absolute inset-x-[1ch] top-4 bottom-2.5">
                <CodeEditor key={`${store}:${resets}`} file={store} starter={room.starter} onRun={run} extensions={extensions} />
              </div>
            </Panel>
            <Panel name={`output · python ${python}`}>
              <pre ref={outRef} aria-live="polite" className="absolute inset-x-[2ch] top-[18px] bottom-2.5 overflow-auto font-[inherit] whitespace-pre-wrap">
                {lines.map((l, i) => <span key={i} className={KIND_CLASS[l.kind]}>{l.text}</span>)}
                <span className="text-ph-dim">{busy ? "" : "$ "}</span>
              </pre>
            </Panel>
          </div>

          {/* the camera picture draws its own scanlines, so this pane sits above the screen's overlay */}
          <Panel name={room.name.toLowerCase()} active className="z-[7] bg-black px-[2ch] pt-3.5 pb-3">
            <DemoCamera
              room={room.cam}
              cracked={cracked}
              names={rooms.map(r => r.name)}
              osd={osd}
              say={say}
              onMonitor={m => { monitor.current = m; }}
            />
            <DemoLockPanel room={room} view={view} />
          </Panel>
        </div>

        {editing && <SettingsPanel settings={settings} saved={saved} onChange={saveSettings} room={current} onClose={() => setEditing(false)} />}
      </main>

      <KeyBar
        keys={[
          { key: "F5", label: phase === "running" ? "Stop" : "Run", onPress: run },
          { key: "F9", label: "Skip", onPress: () => director.current?.skip() },
          { key: "F4", label: `Speed ${speed}`, onPress: cycleSpeed },
          { key: "F3", label: "Settings", onPress: () => setEditing(e => !e) },
          { key: "F2", label: "Hint", onPress: hint },
          { key: "F8", label: "Reset", onPress: reset },
        ]}
      >
        <nav aria-label="Rooms">
          <ol className="flex">
            {rooms.map((r, i) => settings.rooms[i].on && (
              <li key={r.name}>
                <button
                  type="button"
                  aria-current={i === current ? "step" : undefined}
                  onClick={() => i !== current && choose(i)}
                  className={`px-[1ch] focus-visible:outline-2 focus-visible:outline-ph ${i === current ? "inverse shadow-none" : "cursor-pointer text-ph-dim hover:text-ph"}`}
                >
                  {i + 1} {r.name.toLowerCase()}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      </KeyBar>
    </Screen>
  );
}
