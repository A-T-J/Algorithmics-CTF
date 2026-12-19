"use client";

import { useCallback, useEffect, useState } from "react";
import { emptyLock, TASKS, type LockState } from "@/lib/game/tasks";
import { clearCode, usePlayer } from "@/lib/storage";
import CameraMonitor from "./CameraMonitor";
import CodeEditor from "./CodeEditor";
import GameFooter from "./GameFooter";
import GameHeader from "./GameHeader";
import LockPanel from "./LockPanel";
import Panel from "./Panel";

/** In development every room can be opened from the key bar, to work on any of them. */
const ALL_OPEN = process.env.NODE_ENV !== "production";

/** The heist, on the fired dev's green screen: Python on the left, Artificialslop's cameras on the right. */
export default function Game() {
  const player = usePlayer();
  const [current, setCurrent] = useState(0);
  const [cracked] = useState<boolean[]>(() => TASKS.map(() => false));
  const [locks] = useState<LockState[]>(() => TASKS.map(emptyLock));
  const [output, setOutput] = useState<string[]>([]);
  const [resets, setResets] = useState(0);
  const [resetArmed, setResetArmed] = useState(false);
  const task = TASKS[current];

  const canOpen = (i: number) => ALL_OPEN || i === 0 || cracked[i - 1];

  const run = useCallback(() => {
    // TODO: run the code with Python in the browser and send every vault.check() to the lock
    setOutput(o => [...o, `$ python ${task.file}`, "The Python runner isn't connected yet."]);
  }, [task.file]);

  // resetting throws away the student's code, so it asks once more
  const reset = useCallback(() => {
    if (!resetArmed) { setResetArmed(true); return; }
    setResetArmed(false);
    clearCode(task.file);
    setResets(n => n + 1);                           // remounts the editor with the starter code
  }, [resetArmed, task.file]);

  useEffect(() => {
    if (!resetArmed) return;
    const t = setTimeout(() => setResetArmed(false), 3000);
    return () => clearTimeout(t);
  }, [resetArmed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F5") { e.preventDefault(); run(); }        // instead of reloading the page
      else if (e.key === "F8") { e.preventDefault(); reset(); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [run, reset]);

  function open(i: number) {
    if (i === current) return;
    setCurrent(i);
    setOutput([]);
    setResetArmed(false);
  }

  return (
    <div className="h-dvh bg-black p-2.5 font-terminal text-[22px] leading-[1.2] text-ph phosphor short:text-[20px]">
      <div className="relative grid h-full grid-rows-[auto_1fr_auto] gap-3.5 overflow-hidden rounded-[18px] bg-crt px-4 py-3">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5] scanlines" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[6] bg-[radial-gradient(ellipse_at_50%_45%,transparent_62%,rgb(0_0_0/.55)_100%)]" />

        <GameHeader task={task} index={current} total={TASKS.length} player={player} />

        <main className="grid min-h-0 grid-cols-[47fr_53fr] gap-[2ch]">
          <div className="grid min-h-0 grid-rows-[1fr_minmax(110px,28%)] gap-[18px]">
            <Panel name={task.file} active>
              <div className="absolute inset-x-[1ch] top-4 bottom-2.5">
                <CodeEditor key={`${task.file}:${resets}`} file={task.file} starter={task.starter} onRun={run} />
              </div>
            </Panel>
            <Panel name="output">
              <pre aria-live="polite" className="absolute inset-x-[2ch] top-[18px] bottom-2.5 overflow-auto font-[inherit] whitespace-pre-wrap">
                {[...output, "$ "].map((line, i) => (
                  <span key={i}>
                    {line.startsWith("$") ? <><span className="text-ph-dim">$</span>{line.slice(1)}</> : line}
                    {"\n"}
                  </span>
                ))}
              </pre>
            </Panel>
          </div>

          {/* the camera picture draws its own scanlines, so this pane sits above the screen's overlay */}
          <Panel name={task.room.toLowerCase()} active className="z-[7] bg-black px-[2ch] pt-3.5 pb-3">
            <CameraMonitor room={current} cracked={cracked} />
            <LockPanel task={task} lock={locks[current]} />
          </Panel>
        </main>

        <GameFooter
          keys={[
            { key: "F5", label: "Run", onPress: run },
            { key: "F8", label: resetArmed ? "Press again to reset" : "Reset", onPress: reset },
          ]}
          current={current}
          cracked={cracked}
          canOpen={canOpen}
          onOpen={open}
        />
      </div>
    </div>
  );
}
