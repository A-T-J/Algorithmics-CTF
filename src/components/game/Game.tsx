"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { errorText, type Run } from "@/lib/api";
import { useHeist, type Heist } from "@/lib/game/heist";
import type { MonitorHandle } from "@/lib/game/monitor";
import { toggleMute, useMuted } from "@/lib/game/sounds";
import { heistCompletions } from "@/lib/heist/completions";
import { modules as modulesIn } from "@/lib/heist/modules";
import type { DemoRoom, RobotCommand } from "@/lib/heist/protocol";
import * as runner from "@/lib/heist/runner";
import { ROOM_NAMES } from "@/lib/heist/settings";
import { clearCode, loadCode } from "@/lib/storage";
import type { Session } from "@/lib/team/session";
import CameraView from "./CameraView";
import CodeEditor from "./CodeEditor";
import GameFooter from "./GameFooter";
import GameHeader, { useEventState } from "./GameHeader";
import LockPanel from "./LockPanel";
import ModulesPanel from "./ModulesPanel";
import Output from "./Output";
import Scoreboard from "./Scoreboard";
import { useClock } from "./useClock";
import { shutAgain, useRun } from "./useRun";
import Panel from "@/components/crt/Panel";
import Screen from "@/components/crt/Screen";

/** In development every room can be opened from the key bar, to work on any of them. */
const ALL_OPEN = process.env.NODE_ENV !== "production";

/** what Python calls the rooms, in the order they are played */
const nameOf = (i: number) => `room${i + 1}`;

/* What a program does with AlgoBot, before it runs: enough to know if it has to wait for him. Comments don't count. */
const says = (program: string, what: RegExp) => program.split("\n").some(l => what.test(l.split("#", 1)[0]));
const USES_HIM = /\balgobot\b/, SENDS_HIM_AWAY = /\b(goto|disconnect_from_lock)\b/;
const and = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]);

/**
 * The heist, on the fired dev's green screen: Python on the left, Artificialslop's cameras on the right. The cameras
 * film the rooms behind the office (PlayScreen): `monitor` moves AlgoBot there and picks the camera, the picture itself
 * is the office's own canvas, which goes into `feed` while you sit. `active` false hides its keys.
 */
export default function Game({ active, rooms, heist, session, monitor: cameras, feed, still, settle, onLeave, onReady }: {
  active: boolean;
  rooms: readonly DemoRoom[];
  heist: Heist;
  /** null in open practice */
  session: Session | null;
  monitor: RefObject<MonitorHandle | null>;
  feed: RefObject<HTMLDivElement | null>;
  /** a still of the same picture, under it */
  still: RefObject<HTMLCanvasElement | null>;
  /** AlgoBot to where he really is, before a program starts */
  settle: () => void;
  onLeave: () => void;
  /** the page is there, to be painted on your monitor */
  onReady: () => void;
}) {
  const { opened, robot, connected } = useHeist(heist);
  const cracked = useMemo(() => rooms.map(r => opened[r.cam]), [rooms, opened]);
  /** where AlgoBot is, in the list; -1: a room nobody plays */
  const at = rooms.findIndex(r => r.cam === robot - 1);
  const [current, setCurrent] = useState(() => Math.max(0, at));
  const [resets, setResets] = useState(0);
  const [resetArmed, setResetArmed] = useState(false);
  const [side, setSide] = useState<"modules" | "scores" | null>(null);   // in place of the cameras
  const [solo, setSolo] = useState<number | null>(null);   // the camera picked with camera.show(); null: all four
  const room = rooms[current], { spec } = room;
  const names = useMemo(() => rooms.map(r => r.name), [rooms]);
  // "room2" in Python is the second room they play; on the map it may be another one, if the host left some out
  const [monitor] = useState(() => ({
    get current(): MonitorHandle | null {
      const m = cameras.current;
      const placed = (cmd: RobotCommand) => (cmd.kind === "goto" ? { ...cmd, room: nameOf(rooms[Number(cmd.room.slice(4)) - 1]?.cam ?? 0) } : cmd);
      return m && { ...m, robot: { ...m.robot, play: cmd => m.robot.play(placed(cmd)) } };
    },
  }));
  const program = useRun(monitor), muted = useMuted();
  const { phase, print } = program;
  const event = useEventState(session), over = !!useClock(session && event ? session.endsAt : null)?.over;
  const extensions = useMemo(() => [heistCompletions(modulesIn({ rows: spec.lock!.rows > 1, words: !!spec.words, rooms: true }))], [spec]);

  /** its door is open, so AlgoBot can go there */
  const reachable = (i: number) => i === 0 || cracked[i - 1];
  const canOpen = (i: number) => ALL_OPEN || reachable(i);

  useEffect(() => onReady(), [onReady]);
  // the room you are working on; while a program runs, wherever it takes AlgoBot. (There are always four cameras; a host
  // can leave rooms out, so a room's camera is not its place in the list.)
  const live = phase !== "idle" && at >= 0 ? rooms[at].cam : room.cam;
  useEffect(() => { cameras.current?.show(live, []); }, [cameras, live, active]);
  useEffect(() => { cameras.current?.pick(solo); }, [cameras, solo, active]);
  /** what AlgoBot needs before he can try this lock */
  const first = cracked[current] || (at === current && connected) ? ""
    : !reachable(current) ? `The way to this room is shut. Open room ${cracked.indexOf(false) + 1} first, at the bottom right.\n`
    : at === current ? "AlgoBot isn't connected to this lock yet: algobot.connect_to_lock()\n"
    : `AlgoBot is in ${at < 0 ? "another room" : `room ${at + 1}`}. ${connected ? "Disconnect him, then send him here: algobot.disconnect_from_lock() and" : "Send him here first:"} algobot.goto("${nameOf(current)}")\n`;
  // every render, so that it is always this render's program
  useEffect(() => heist.onTaken(program.disconnected));
  useEffect(() => heist.onAlarm(program.alarmed));

  // a teammate opened a door
  const told = useRef<Set<number> | null>(null);
  useEffect(() => {
    if (!event) return;
    const open = event.rooms.filter(r => r.opened), before = told.current;
    told.current = new Set(open.map(r => r.number));
    if (!before) return;
    for (const r of open) if (!before.has(r.number) && r.openedBy && r.openedBy !== event.me?.name) print(`${r.openedBy} opened the ${r.name.toLowerCase()}.\n`);
  });
  // the end: how everybody did
  const [ended, setEnded] = useState(false);
  if (over !== ended) { setEnded(over); if (over) setSide("scores"); }

  // Python starts once they sit down: the office has stopped drawing by then, so it gets the whole laptop
  useEffect(() => { if (active) runner.warmUp(); }, [active]);

  function run() {
    setSide(null);                                   // back to the cameras, to watch him
    const next = names[current + 1], text = loadCode(spec.file) ?? room.starter;
    const own = says(text, USES_HIM), leaves = says(text, SENDS_HIM_AWAY);
    let ours: Run | null = null, off = () => {};
    const here = () => {
      const now = heist.state, there = rooms.findIndex(r => r.cam === now.robot - 1);
      return {
        ...spec, room: nameOf(current), at: there < 0 ? "office" : nameOf(there), connected: now.connected,
        rooms: names.flatMap((_, i) => (i === 0 || now.opened[rooms[i - 1].cam] ? [nameOf(i)] : [])),
        cameras: names.map((_, i) => nameOf(i)),      // every room's, locked or not: they are all on the screen anyway
      };
    };
    program.run(text, !session ? here : async live => {
      // connected, everybody tries the lock at once; what he does with his body is one program after the other
      const free = () => !own || (heist.state.connected && !leaves);
      off = heist.subscribe(() => { if (free()) session.done(); });
      await session.turn({ live, free, onWait: ahead => print(`AlgoBot is busy. You are after ${and(ahead)}.\n`) });
      if (!live()) return here();
      ours = await session.start(room.cam + 1, text);
      if (live() && !free()) settle();
      return { ...here(), lock: ours.spec.lock };
    }, {
      file: spec.file,
      next: next && `Next: ${current + 2} ${next.toLowerCase()}, at the bottom right. To send him there: algobot.disconnect_from_lock(), then algobot.goto("${nameOf(current + 1)}")`,
      onOpen: tried => {
        heist.open(room.cam);
        if (session && ours) session.finish(ours, tried).then(
          r => print(r.points ? `+${r.points} points.\n` : "Your team already had the points for this door.\n"),
          e => print(`${errorText(e)}\n`, "err"));
      },
      onEnd: (done, tried) => {
        off();
        session?.done();
        // one that opened the lock is told by onOpen; one that was thrown away doesn't count
        const before = heist.state;
        if (session && ours && done && done.status !== "opened") session.finish(ours, tried).catch(() => {});
        if (!session && done?.status === "alarm") heist.alarm();
        if (heist.state !== before) print(`${shutAgain(heist.state.connected)}${current ? "Fix this program, then open room 1 again: it is at the bottom right.\n" : ""}`);
      },
      onCamera: view => setSolo(view === "all" ? null : rooms[Number(view.slice(4)) - 1].cam),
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
    setSolo(null);                                   // another room: all four again
    setResetArmed(false);
  }

  return (
    <Screen>
      <GameHeader name={room.name} index={current} total={rooms.length} session={session} />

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
          <div className="grid min-h-0" style={{ visibility: side ? "hidden" : undefined }}>
            {/* the camera picture draws its own scanlines, so this pane sits above the screen's overlay */}
            <Panel name={room.name.toLowerCase()} active className="z-[7] bg-black px-[2ch] pt-3.5 pb-3">
              <CameraView names={ROOM_NAMES} room={live} solo={solo} osd={program.osd} say={program.say}>
                <canvas ref={still} width={704} height={608} className="absolute inset-0 size-full" />
                <div ref={feed} aria-hidden="true" className="absolute inset-0 overflow-hidden" />
              </CameraView>
              <LockPanel brief={first + room.brief} spec={spec} view={program.view} />
            </Panel>
          </div>
          {side === "modules" && <ModulesPanel rows={spec.lock!.rows > 1} words={!!spec.words} rooms />}
          {side === "scores" && event && (
            <Panel name={over ? "final scores" : "scores"} active className="overflow-auto px-[2ch] pt-5 pb-3">
              <Scoreboard board={event.board} rooms={event.rooms} mine={event.me?.teamId} />
            </Panel>
          )}
        </div>
      </main>

      <GameFooter
        active={active}
        keys={[
          { key: "F5", label: phase === "running" || phase === "waiting" ? "Stop" : "Run", onPress: run },
          ...(phase === "replaying" ? [{ key: "Escape", label: "Skip", onPress: program.skip }] : []),
          { key: "F2", label: side === "modules" ? "Cameras" : "Modules", onPress: () => setSide(s => (s === "modules" ? null : "modules")) },
          ...(session ? [{ key: "F4", label: side === "scores" ? "Cameras" : "Scores", onPress: () => setSide(s => (s === "scores" ? null : "scores")) }] : []),
          { key: "F7", label: muted ? "Sound on" : "Mute", onPress: toggleMute },
          { key: "F8", label: resetArmed ? "Press again to reset" : "Reset", onPress: reset },
          { key: "F9", label: "Leave PC", onPress: onLeave },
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
