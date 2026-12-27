"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MonitorHandle } from "@/lib/game/monitor";
import { roomsFor } from "@/lib/game/tasks";
import { heistCompletions } from "@/lib/heist/completions";
import { modules as modulesIn } from "@/lib/heist/modules";
import * as runner from "@/lib/heist/runner";
import { ROOM_NAMES } from "@/lib/heist/settings";
import { clearCode, loadCode, loadPlayer } from "@/lib/storage";
import CameraMonitor from "./CameraMonitor";
import CodeEditor from "./CodeEditor";
import GameFooter from "./GameFooter";
import GameHeader from "./GameHeader";
import LockPanel from "./LockPanel";
import ModulesPanel from "./ModulesPanel";
import Output from "./Output";
import { useRun } from "./useRun";
import Panel from "@/components/crt/Panel";
import Screen from "@/components/crt/Screen";

/** In development every room can be opened from the key bar, to work on any of them. */
const ALL_OPEN = process.env.NODE_ENV !== "production";

/** The heist, on the fired dev's green screen: Python on the left, Artificialslop's cameras on the right.
 *  Embedded in the office (PlayScreen): `active` false hides its keys and cameras, `onLeave` adds the key that stands up,
 *  `onReady` says the whole page is there, cameras included. */
export default function Game({ active = true, onLeave, onReady }: { active?: boolean; onLeave?: () => void; onReady?: () => void }) {
  const [current, setCurrent] = useState(0);
  const [rooms] = useState(() => roomsFor(loadPlayer()?.event));
  const [cracked, setCracked] = useState<boolean[]>(() => rooms.map(() => false));
  const [resets, setResets] = useState(0);
  const [resetArmed, setResetArmed] = useState(false);
  const [modules, setModules] = useState(false);     // the modules' folders are open, in place of the cameras
  const room = rooms[current], { spec } = room;
  const names = useMemo(() => rooms.map(r => r.name), [rooms]);
  const monitor = useRef<MonitorHandle | null>(null);
  const program = useRun(monitor);
  const { phase, open } = program;
  const extensions = useMemo(() => [heistCompletions(modulesIn({ rows: spec.lock!.rows > 1, words: !!spec.words }))], [spec]);

  const canOpen = (i: number) => ALL_OPEN || i === 0 || cracked[i - 1];

  // an opened room stays open; running a program there again shuts its door until that program opens it too
  const doors = useMemo(() => cracked.map((c, i) => (i === current && phase !== "idle" ? open : c)), [cracked, current, phase, open]);
  // there are always four cameras; a host can leave rooms out, so a room's camera is not its place in the list
  const cameras = useMemo(() => ROOM_NAMES.map((_, cam) => doors[rooms.findIndex(r => r.cam === cam)] ?? false), [rooms, doors]);

  // Python starts once they sit down: the office has stopped drawing by then, so it gets the whole laptop
  useEffect(() => { if (active) runner.warmUp(); }, [active]);

  function run() {
    setModules(false);                               // back to the cameras, to watch him
    const at = current, next = names[at + 1];
    program.run(loadCode(spec.file) ?? room.starter, spec, {
      next: next && `Next: ${at + 2} ${next.toLowerCase()}, at the bottom right.`,
      onOpen: () => setCracked(c => c.map((x, i) => x || i === at)),
    });
  }

  // resetting throws away the student's code, so it asks once more
  const reset = useCallback(() => {
    if (!resetArmed) { setResetArmed(true); return; }
    setResetArmed(false);
    clearCode(spec.file);
    setResets(n => n + 1);                           // remounts the editor with the starter code
  }, [resetArmed, spec.file]);

  useEffect(() => {
    if (!resetArmed) return;
    const t = setTimeout(() => setResetArmed(false), 3000);
    return () => clearTimeout(t);
  }, [resetArmed]);

  function enter(i: number) {
    if (i === current) return;
    program.reset();
    setCurrent(i);
    setResetArmed(false);
  }

  return (
    <Screen>
      <GameHeader name={room.name} index={current} total={rooms.length} />

      <main className="grid min-h-0 grid-cols-[47fr_53fr] gap-[2ch]">
        <div className="grid min-h-0 grid-rows-[1fr_minmax(110px,28%)] gap-[18px]">
          <Panel name={spec.file} active>
            <div className="absolute inset-x-[1ch] top-4 bottom-2.5">
              <CodeEditor key={`${spec.file}:${resets}`} file={spec.file} starter={room.starter} onRun={run} extensions={extensions} />
            </div>
          </Panel>
          <Panel name={program.python === "loading" ? "output · starting python" : "output"}>
            <Output lines={program.lines} busy={phase !== "idle"} />
          </Panel>
        </div>

        <div className="grid min-h-0 *:[grid-area:1/1]">
          {/* hidden and not removed, so the cameras stay built; inline, because the monitor's picture looks for that (pagePicture.ts) */}
          <div className="grid min-h-0" style={{ visibility: modules ? "hidden" : undefined }}>
            {/* the camera picture draws its own scanlines, so this pane sits above the screen's overlay */}
            <Panel name={room.name.toLowerCase()} active className="z-[7] bg-black px-[2ch] pt-3.5 pb-3">
              <CameraMonitor
                names={ROOM_NAMES}
                room={room.cam}
                cracked={cameras}
                active={active && !modules}
                osd={program.osd}
                say={program.say}
                onMonitor={m => { monitor.current = m; }}
                onReady={onReady}
              />
              <LockPanel brief={room.brief} spec={spec} view={program.view} />
            </Panel>
          </div>
          {modules && <ModulesPanel rows={spec.lock!.rows > 1} words={!!spec.words} />}
        </div>
      </main>

      <GameFooter
        active={active}
        keys={[
          { key: "F5", label: phase === "running" ? "Stop" : "Run", onPress: run },
          ...(phase === "replaying" ? [{ key: "Escape", label: "Skip", onPress: program.skip }] : []),
          { key: "F2", label: modules ? "Cameras" : "Modules", onPress: () => setModules(m => !m) },
          { key: "F8", label: resetArmed ? "Press again to reset" : "Reset", onPress: reset },
          ...(onLeave ? [{ key: "F9", label: "Leave PC", onPress: onLeave }] : []),
        ]}
        names={names}
        current={current}
        cracked={cracked}
        canOpen={canOpen}
        onOpen={enter}
      />
    </Screen>
  );
}
