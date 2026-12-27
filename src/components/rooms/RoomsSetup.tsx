"use client";

import { EditorView } from "@codemirror/view";
import { useEffect, useMemo, useRef, useState } from "react";
import Button from "@/components/crt/Button";
import Dialog from "@/components/crt/Dialog";
import KeyBar from "@/components/crt/KeyBar";
import Panel from "@/components/crt/Panel";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import CameraMonitor from "@/components/game/CameraMonitor";
import CodeEditor from "@/components/game/CodeEditor";
import CodeView from "@/components/game/CodeView";
import LockPanel from "@/components/game/LockPanel";
import ModulesPanel from "@/components/game/ModulesPanel";
import Output from "@/components/game/Output";
import { useRun } from "@/components/game/useRun";
import type { MonitorHandle } from "@/lib/game/monitor";
import { heistCompletions } from "@/lib/heist/completions";
import { modules as modulesIn } from "@/lib/heist/modules";
import * as runner from "@/lib/heist/runner";
import { buildRooms, DEFAULT, ROOM_NAMES, saveSettings, useSavedSetups, useSettings, type RoomSettings, type Settings } from "@/lib/heist/settings";
import { problem, solutions, untypeable } from "@/lib/heist/solution";
import RoomOptions from "./RoomOptions";
import RoomSteps from "./RoomSteps";
import Setups from "./Setups";

/** what Python calls the rooms; a try here may go to any of them and look through any camera */
const PYTHON_ROOMS = ROOM_NAMES.map((_, i) => `room${i + 1}`);

/** a button in a pane's border */
const ON_BORDER = "cursor-pointer px-[1ch] hover:text-ph-hi focus-visible:outline-2 focus-visible:outline-ph";
/** and one of its tabs, lit like the current room's step */
const tab = (on: boolean) => `px-[1ch] focus-visible:outline-2 focus-visible:outline-ph ${on ? "inverse shadow-none" : "cursor-pointer text-ph-dim hover:text-ph"}`;

/**
 * The host's second step: the game as the students will see it, with each room's options and its solutions where
 * their code goes, one at a time. The lock, the brief and the solutions follow every change, and F5 lets AlgoBot
 * try what is in the editor. What the host types over a solution lasts until that room's options change, and goes nowhere.
 * The other tab is the code the students start with, only to read.
 */
export default function RoomsSetup({ onBack, onCreate }: { onBack: () => void; onCreate: (rooms: RoomSettings[]) => void }) {
  const settings = useSettings();
  const saved = useSavedSetups();
  const rooms = useMemo(() => buildRooms(settings.rooms), [settings]);
  const [at, setAt] = useState(0);
  const [setups, setSetups] = useState(false);          // the saved setups are open
  const [modules, setModules] = useState(false);        // the modules' folders are open, in place of the cameras
  const [solo, setSolo] = useState<number | null>(null);   // the camera picked with camera.show(); null: all four
  const [starting, setStarting] = useState(false);      // the tab with the code the students start with, not the solutions
  const [picked, setPicked] = useState(0);              // which of the room's solutions is in the editor
  const [edits, setEdits] = useState<Record<string, string | undefined>>({});   // over a solution, by "room:solution"
  const [fresh, setFresh] = useState(0);                // a new number remounts the editor with the room's text
  const s = settings.rooms[at], room = rooms[at];
  const codes = useMemo(() => solutions(s), [s]);
  const nth = Math.min(picked, codes.length - 1);       // other options can leave fewer solutions
  const code = codes[nth], edit = `${at}:${nth}`, text = starting ? room.starter : edits[edit] ?? code;
  const arrows = codes.length < 2 ? "hidden" : starting ? "invisible" : "";   // invisible keeps their place, so the tabs stay put
  const rows = room.spec.lock!.rows > 1, words = !!room.spec.words;
  const extensions = useMemo(() => [heistCompletions(modulesIn({ rows, words, rooms: true })), EditorView.lineWrapping], [rows, words]);
  const wrong = s.on ? problem(s) : null;
  const broken = settings.rooms.findIndex(r => r.on && untypeable(r));   // a room nobody could open

  const monitor = useRef<MonitorHandle | null>(null);
  const program = useRun(monitor);
  const { phase, open } = program;
  const cameras = useMemo(() => ROOM_NAMES.map((_, cam) => open && cam === at), [open, at]);
  const names = useMemo(() => ROOM_NAMES.map((n, i) => (settings.rooms[i].on ? n : `${n}: skipped`)), [settings]);

  const options = useRef<HTMLDivElement>(null), dialog = useRef<HTMLDivElement>(null);
  useEffect(() => { (setups ? dialog : options).current?.querySelector<HTMLElement>("input:enabled, button:enabled")?.focus(); }, [setups]);

  function change(next: Settings) {
    program.reset();                                   // the last try was for another lock
    // and so was what was typed over its solutions
    const same = (room: number) => next.rooms[room] === settings.rooms[room];
    setEdits(e => Object.fromEntries(Object.entries(e).filter(([key]) => same(parseInt(key)))));
    setFresh(n => n + 1);
    setSolo(null);
    saveSettings(next);
  }
  function go(next: number) {
    program.reset();
    setSolo(null);
    setPicked(0);
    setAt(next);
  }
  /** The next solution, or the one before; after the last comes the first. */
  function browse(by: number) {
    program.reset();                                   // the last try was of another program
    setSolo(null);
    setPicked((nth + by + codes.length) % codes.length);
  }
  function show(start: boolean) {
    if (start === starting) return;
    program.reset();
    setSolo(null);
    setStarting(start);
  }
  function resetCode() {
    setEdits(e => ({ ...e, [edit]: undefined }));
    setFresh(n => n + 1);
  }
  function tryIt() {
    setModules(false);                                 // back to the cameras, to watch him
    program.run(text, { ...room.spec, at: PYTHON_ROOMS[at], rooms: PYTHON_ROOMS, cameras: PYTHON_ROOMS }, {
      onCamera: view => setSolo(view === "all" ? null : PYTHON_ROOMS.indexOf(view)),
    });
  }

  return (
    <Screen>
      <TitleBar>host an event: room {at + 1} of {rooms.length}: {room.name.toLowerCase()}</TitleBar>

      {/* the cameras are always wide enough for the widest lock, so nothing shifts while its size changes */}
      <main className="relative grid min-h-0 grid-cols-[minmax(0,47fr)_minmax(744px,53fr)] gap-[2ch]">
        <div inert={setups} className="grid min-h-0 grid-rows-[auto_1fr_minmax(100px,22%)] gap-[18px]">
          <Panel name="options" active className="px-[1.5ch] pt-4 pb-2.5">
            <div ref={options}>
              <RoomOptions
                key={at} room={s} usual={DEFAULT.rooms[at]} last={s.on && settings.rooms.filter(r => r.on).length === 1}
                onChange={patch => change({ ...settings, rooms: settings.rooms.map((r, i) => (i === at ? { ...r, ...patch } : r)) })}
              />
            </div>
            {wrong && <p role="status" className="mt-1 text-ph-hi">! {wrong}</p>}
          </Panel>
          <Panel
            active className="pt-4"
            name={s.on ? (
              <span className="-mx-[1ch] flex">
                <button type="button" onClick={() => browse(-1)} aria-label="Previous solution" title="Previous solution" className={`${ON_BORDER} ${arrows}`}>&lt;</button>
                <button type="button" onClick={() => show(false)} aria-pressed={!starting} className={tab(!starting)}>solution{codes.length > 1 && ` ${nth + 1}`}</button>
                <button type="button" onClick={() => browse(1)} aria-label="Next solution" title="Next solution" className={`${ON_BORDER} ${arrows}`}>&gt;</button>
                <button type="button" onClick={() => show(true)} aria-pressed={starting} className={tab(starting)}>what students see</button>
              </span>
            ) : room.spec.file}
          >
            {!s.on ? <p className="px-[1.5ch] text-ph-dim">Students don&apos;t play this room.</p> : starting ? (
              <>
                <span className="absolute -top-[0.65em] right-[1.5ch] z-10 bg-crt px-[1ch] text-ph-dim">{room.spec.file}</span>
                <div className="absolute inset-x-[1ch] top-4 bottom-2.5">
                  <CodeView label={`${room.spec.file}, the code students start with`} code={room.starter} />
                </div>
              </>
            ) : (
              <>
                <button
                  type="button" onClick={resetCode} disabled={text === code} title="Put the solution back"
                  className={`absolute -top-[0.65em] right-[1.5ch] z-10 bg-crt disabled:cursor-default disabled:text-ph-faint ${ON_BORDER}`}
                >
                  [reset]
                </button>
                <div className="absolute inset-x-[1ch] top-4 bottom-2.5">
                  <CodeEditor
                    key={`${edit}:${fresh}`} file={room.spec.file} starter={code} onRun={tryIt} extensions={extensions}
                    keep={{ load: () => edits[edit] ?? null, save: typed => setEdits(e => ({ ...e, [edit]: typed })) }}
                  />
                </div>
              </>
            )}
          </Panel>
          <Panel name={program.python === "loading" ? "output · starting python" : "output"}>
            <Output lines={program.lines} busy={phase !== "idle"} />
          </Panel>
        </div>

        <div className="grid min-h-0 *:[grid-area:1/1]">
          {/* hidden and not removed, so the cameras stay built */}
          <div className="grid min-h-0" style={{ visibility: modules ? "hidden" : undefined }}>
            {/* the camera picture draws its own scanlines, so this pane sits above the screen's overlay */}
            <Panel name={room.name.toLowerCase()} active className="z-[7] bg-black px-[2ch] pt-3.5 pb-3">
              <CameraMonitor
                names={names} room={at} solo={solo} cracked={cameras} osd={program.osd} say={program.say}
                onMonitor={m => { monitor.current = m; }}
                onReady={runner.warmUp}
              />
              {s.on && <LockPanel brief={room.brief} spec={room.spec} view={program.view} />}
            </Panel>
          </div>
          {modules && <ModulesPanel rows={rows} words={words} rooms />}
        </div>

        {setups && (
          <div ref={dialog} role="dialog" aria-label="Saved setups" className="absolute inset-0 z-20 grid place-items-center bg-crt/80">
            <div className="bg-crt">
              <Dialog name="saved setups">
                <Setups key={settings.name ?? ""} settings={settings} saved={saved} onLoad={change} />
                <div className="mt-6 flex justify-end"><Button onClick={() => setSetups(false)}>Done</Button></div>
              </Dialog>
            </div>
          </div>
        )}
      </main>

      <KeyBar keys={setups ? [{ key: "Escape", label: "Done", onPress: () => setSetups(false) }] : [
        ...(s.on ? [{ key: "F5", label: phase === "running" ? "Stop" : "Try it", onPress: tryIt }] : []),
        ...(phase === "replaying" ? [{ key: "F9", label: "To the end", onPress: program.skip }] : []),
        { key: "F2", label: modules ? "Cameras" : "Modules", onPress: () => setModules(m => !m) },
        { key: "F3", label: "Setups", onPress: () => setSetups(true) },
        { key: "Escape", label: "Back", onPress: onBack },
      ]}>
        <div inert={setups} className="flex gap-[1ch]">
          <RoomSteps rooms={settings.rooms} current={at} onPick={i => i !== at && go(i)} />
          {at < rooms.length - 1 && <Button onClick={() => go(at + 1)}>Next room</Button>}
          <Button disabled={broken >= 0} title={broken >= 0 ? `Room ${broken + 1} can't be opened` : undefined} onClick={() => onCreate(settings.rooms)}>Create event</Button>
        </div>
      </KeyBar>
    </Screen>
  );
}
