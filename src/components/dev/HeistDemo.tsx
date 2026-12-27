"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import CodeEditor from "@/components/game/CodeEditor";
import Output from "@/components/game/Output";
import { useRun } from "@/components/game/useRun";
import KeyBar from "@/components/crt/KeyBar";
import Panel from "@/components/crt/Panel";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import type { MonitorHandle } from "@/lib/game/monitor";
import { heistCompletions } from "@/lib/heist/completions";
import type { SpeedMode } from "@/lib/heist/director";
import { modules } from "@/lib/heist/modules";
import { buildRooms, saveSettings, settingsLabel, useSavedSetups, useSettings } from "@/lib/heist/settings";
import { explain, solutions } from "@/lib/heist/solution";
import * as runner from "@/lib/heist/runner";
import { clearCode, loadCode, saveCode } from "@/lib/storage";
import DemoCamera from "./DemoCamera";
import DemoLockPanel from "./DemoLockPanel";
import SettingsPanel from "@/components/rooms/SettingsPanel";

const SPEEDS: SpeedMode[] = ["auto", "1x", "max"];

/**
 * Interactive example of the plan (docs/ctf-plan.md): the four camera rooms with the settings
 * applied, real Python in the browser, and AlgoBot replaying every lock.check().
 */
export default function HeistDemo() {
  const settings = useSettings();
  const saved = useSavedSetups();
  const rooms = useMemo(() => buildRooms(settings.rooms), [settings]);
  const [picked, setPicked] = useState(0);
  const current = settings.rooms[picked]?.on ? picked : Math.max(0, settings.rooms.findIndex(r => r.on));
  const room = rooms[current];
  const label = settingsLabel(settings, saved);
  const [editing, setEditing] = useState(false);

  const [speed, setSpeed] = useState<SpeedMode>("auto");
  const [hints, setHints] = useState(0);
  const [resets, setResets] = useState(0);

  const monitor = useRef<MonitorHandle | null>(null);
  const program = useRun(monitor);
  const { phase, open } = program;
  const cracked = useMemo(() => rooms.map((_, i) => open && i === room.cam), [rooms, open, room.cam]);

  const store = `dev-heist/${room.spec.file}`;
  const extensions = useMemo(
    () => [heistCompletions(modules({ rows: room.spec.lock!.rows > 1, words: !!room.spec.words }))],
    [room],
  );

  useEffect(() => runner.warmUp(), []);

  const run = () => program.run(loadCode(store) ?? room.starter, room.spec, { mode: speed });

  function choose(next: number) {
    program.reset();
    setPicked(next);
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
    if (hints >= room.hints.length) { program.print("No more hints for this room.\n"); return; }
    program.print(`HINT ${hints + 1}: ${room.hints[hints]}\n`);
    setHints(h => h + 1);
  }

  function cycleSpeed() {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    program.setMode(next);
  }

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
              {[{ label: "Intended", code: solutions(settings.rooms[current])[0] }, ...room.solutions].map(s => (
                <button key={s.label} type="button" onClick={() => load(s.code)} className="cursor-pointer whitespace-pre hover:text-ph-hi focus-visible:outline-2 focus-visible:outline-ph">
                  [{s.label}]
                </button>
              ))}
            </div>
          </fieldset>
          <p className="basis-full text-ph-dim">{room.name}: {explain(settings.rooms[current])}</p>
        </div>

        <div className="grid min-h-0 grid-cols-[47fr_53fr] gap-[2ch]">
          <div className="grid min-h-0 grid-rows-[1fr_minmax(110px,30%)] gap-[18px]">
            <Panel name={room.spec.file} active>
              <div className="absolute inset-x-[1ch] top-4 bottom-2.5">
                <CodeEditor key={`${store}:${resets}`} file={store} starter={room.starter} onRun={run} extensions={extensions} />
              </div>
            </Panel>
            <Panel name={`output · python ${program.python}`}>
              <Output lines={program.lines} busy={phase !== "idle"} />
            </Panel>
          </div>

          {/* the camera picture draws its own scanlines, so this pane sits above the screen's overlay */}
          <Panel name={room.name.toLowerCase()} active className="z-[7] bg-black px-[2ch] pt-3.5 pb-3">
            <DemoCamera
              room={room.cam}
              cracked={cracked}
              names={rooms.map(r => r.name)}
              osd={program.osd}
              say={program.say}
              onMonitor={m => { monitor.current = m; }}
            />
            <DemoLockPanel room={room} view={program.view} />
          </Panel>
        </div>

        {editing && <SettingsPanel settings={settings} saved={saved} onChange={saveSettings} room={current} onClose={() => setEditing(false)} />}
      </main>

      <KeyBar
        keys={[
          { key: "F5", label: phase === "running" ? "Stop" : "Run", onPress: run },
          { key: "F9", label: "Skip", onPress: program.skip },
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
