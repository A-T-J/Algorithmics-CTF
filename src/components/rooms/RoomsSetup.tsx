"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Button from "@/components/crt/Button";
import Dialog from "@/components/crt/Dialog";
import KeyBar from "@/components/crt/KeyBar";
import Panel from "@/components/crt/Panel";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import CameraMonitor from "@/components/game/CameraMonitor";
import CodeView from "@/components/game/CodeView";
import LockPanel from "@/components/game/LockPanel";
import { useRun } from "@/components/game/useRun";
import type { MonitorHandle } from "@/lib/game/monitor";
import * as runner from "@/lib/heist/runner";
import { buildRooms, ROOM_NAMES, saveSettings, useSavedSetups, useSettings, type RoomSettings, type Settings } from "@/lib/heist/settings";
import { problem, solution, untypeable } from "@/lib/heist/solution";
import RoomOptions from "./RoomOptions";
import RoomSteps from "./RoomSteps";
import Setups from "./Setups";

/**
 * The host's second step: the game as the students will see it, with each room's options and its solution where
 * their code goes. The lock, the brief and the solution follow every change, and F5 lets AlgoBot try the solution.
 */
export default function RoomsSetup({ onBack, onCreate }: { onBack: () => void; onCreate: (rooms: RoomSettings[]) => void }) {
  const settings = useSettings();
  const saved = useSavedSetups();
  const rooms = useMemo(() => buildRooms(settings.rooms), [settings]);
  const [at, setAt] = useState(0);
  const [setups, setSetups] = useState(false);          // the saved setups are open
  const s = settings.rooms[at], room = rooms[at];
  const code = useMemo(() => solution(s), [s]);
  const wrong = s.on ? problem(s) : null;
  const broken = settings.rooms.findIndex(r => r.on && untypeable(r));   // a room nobody could open

  const monitor = useRef<MonitorHandle | null>(null);
  const program = useRun(monitor);
  const { phase, open } = program;
  const cameras = useMemo(() => ROOM_NAMES.map((_, cam) => open && cam === at), [open, at]);
  const names = useMemo(() => ROOM_NAMES.map((n, i) => (settings.rooms[i].on ? n : `${n}: skipped`)), [settings]);
  const result = phase === "idle" ? program.lines.findLast(l => l.kind === "sys")?.text.trim().split("\n").at(-1)
    : phase === "running" && program.python === "loading" ? "Starting Python..." : null;

  const options = useRef<HTMLDivElement>(null), dialog = useRef<HTMLDivElement>(null);
  useEffect(() => { (setups ? dialog : options).current?.querySelector<HTMLElement>("input:enabled, button:enabled")?.focus(); }, [setups]);

  function change(next: Settings) {
    program.reset();                                   // the last try was for another lock
    saveSettings(next);
  }
  function go(next: number) {
    program.reset();
    setAt(next);
  }

  return (
    <Screen>
      <TitleBar>host an event: room {at + 1} of {rooms.length}: {room.name.toLowerCase()}</TitleBar>

      {/* the cameras are always wide enough for the widest lock, so nothing shifts while its size changes */}
      <main className="relative grid min-h-0 grid-cols-[minmax(0,47fr)_minmax(744px,53fr)] gap-[2ch]">
        <div inert={setups} className="grid min-h-0 grid-rows-[auto_1fr] gap-[18px]">
          <Panel name="options" active className="px-[1.5ch] pt-4 pb-2.5">
            <div ref={options}>
              <RoomOptions
                key={at} room={s} last={s.on && settings.rooms.filter(r => r.on).length === 1}
                onChange={patch => change({ ...settings, rooms: settings.rooms.map((r, i) => (i === at ? { ...r, ...patch } : r)) })}
              />
            </div>
            {wrong && <p role="status" className="mt-1 text-ph-hi">! {wrong}</p>}
          </Panel>
          <Panel name={`solution · ${room.spec.file}`} active className="flex flex-col pt-4 pb-2.5">
            {s.on ? (
              <>
                <div className="relative mx-[1ch] min-h-0 flex-1"><CodeView label="The solution" code={code} /></div>
                {result && <p role="status" className="px-[1.5ch] pt-1 text-ph-hi">{result}</p>}
              </>
            ) : <p className="px-[1.5ch] text-ph-dim">Students don&apos;t play this room.</p>}
          </Panel>
        </div>

        {/* the camera picture draws its own scanlines, so this pane sits above the screen's overlay */}
        <Panel name={room.name.toLowerCase()} active className="z-[7] bg-black px-[2ch] pt-3.5 pb-3">
          <CameraMonitor
            names={names} room={at} cracked={cameras} osd={program.osd} say={program.say}
            onMonitor={m => { monitor.current = m; }}
            onReady={runner.warmUp}
          />
          {s.on && <LockPanel brief={room.brief} spec={room.spec} view={program.view} />}
        </Panel>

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
        ...(s.on ? [{ key: "F5", label: phase === "running" ? "Stop" : "Try it", onPress: () => program.run(code, room.spec) }] : []),
        ...(phase === "replaying" ? [{ key: "F9", label: "To the end", onPress: program.skip }] : []),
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
