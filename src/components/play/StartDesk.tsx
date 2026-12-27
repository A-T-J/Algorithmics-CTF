"use client";

import { EditorView } from "@codemirror/view";
import { useEffect, useRef, useState, type RefObject } from "react";
import KeyBar from "@/components/crt/KeyBar";
import Panel from "@/components/crt/Panel";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import CodeEditor from "@/components/game/CodeEditor";
import Output from "@/components/game/Output";
import type { Kind, Line } from "@/components/game/useRun";
import { toggleMute, useMuted } from "@/lib/game/sounds";
import { heistCompletions } from "@/lib/heist/completions";
import { hintFor } from "@/lib/heist/hints";
import { OFFICE_MODULES } from "@/lib/heist/modules";
import type { RobotCall, RunDone, RunSpec } from "@/lib/heist/protocol";
import * as runner from "@/lib/heist/runner";
import { loadCode, START_FILE as FILE } from "@/lib/storage";

const STARTER = `# ADAM switched AlgoBot off.
# This old computer can still reach him.
#
#   import algobot
#   algobot.goto("room1")

`;
const SPEC: RunSpec = { file: FILE, lock: null, sticky: false, rooms: ["room1"] };
const EXTENSIONS = [heistCompletions(OFFICE_MODULES)];

/**
 * The PC before the first room: Python on the left, the office's own camera on the right. What you write
 * runs for real; AlgoBot does it in the office (`perform`), and with `goto` he leaves it, which ends this page.
 */
export default function StartDesk({ active, signal, feed, still, perform, onType, onLeave, onReady }: {
  active: boolean;
  /** false: the camera's picture is gone, only static is left */
  signal: boolean;
  /** the office's canvas goes in here while you sit */
  feed: RefObject<HTMLDivElement | null>;
  /** a still of the same view, under it */
  still: RefObject<HTMLCanvasElement | null>;
  perform: (call: RobotCall) => Promise<void>;
  onType: () => void;
  onLeave: () => void;
  /** the page is there, to be painted on the monitor */
  onReady: () => void;
}) {
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const muted = useMuted();
  const [python, setPython] = useState<runner.RunnerPhase>("loading");
  const [say, setSay] = useState("");
  const alive = useRef(true), editor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    alive.current = true;
    const off = runner.onStatus(s => setPython(s.phase));
    return () => { alive.current = false; off(); };
  }, []);
  useEffect(() => onReady(), [onReady]);
  useEffect(() => {
    if (!active) return;
    runner.warmUp();
    const el = editor.current?.querySelector<HTMLElement>(".cm-editor"), view = el && EditorView.findFromDOM(el);
    if (!view) return;
    view.dispatch({ selection: { anchor: view.state.doc.length } });   // under the comments, ready to type
    view.focus();
  }, [active]);
  useEffect(() => {
    const c = still.current, g = c?.getContext("2d");
    if (signal || !c || !g) return;
    const px = g.createImageData(c.width / 4, c.height / 4), tile = document.createElement("canvas");
    tile.width = px.width; tile.height = px.height;
    g.imageSmoothingEnabled = false;
    const snow = () => {
      for (let i = 0; i < px.data.length; i += 4) { px.data[i] = px.data[i + 1] = px.data[i + 2] = 30 + Math.random() * 170; px.data[i + 3] = 255; }
      tile.getContext("2d")!.putImageData(px, 0, 0);
      g.drawImage(tile, 0, 0, c.width, c.height);
    };
    snow();
    const t = setInterval(snow, 50);
    return () => clearInterval(t);
  }, [signal, still]);

  const print = (text: string, kind: Kind) => setLines(ls => [...ls, { text, kind }]);

  function finish(d: RunDone) {
    if (d.error && d.error.type !== "RobotError") {
      const room = d.error.type === "NameError" && /'(room\d)'/.exec(d.error.message)?.[1];
      const hint = room ? `A room's name is text, so it needs quotes: algobot.goto("${room}")` : hintFor(d.error);
      if (hint) print(`hint: ${hint}\n`, "sys");
    }
  }

  function run() {
    if (busy) return;
    print(`$ python ${FILE}\n`, "cmd");
    setBusy(true);
    // Python is done in an instant; AlgoBot takes his time, one call after the other
    let queue = Promise.resolve(), gone = false;
    runner.run(loadCode(FILE) ?? STARTER, SPEC, {
      events: es => {
        for (const e of es) {
          if (e.k === "out" || e.k === "err") print(e.text, e.k);
          if (e.k !== "robot") continue;
          const { call } = e;
          // he has left: all he still does for this program is connect to the lock there
          if (gone && call.kind !== "connect" && call.kind !== "disconnect") continue;
          if (call.kind === "goto") gone = true;
          queue = queue.then(async () => {
            if (!alive.current) return;
            if (call.kind === "say") { print(`AlgoBot: ${call.text}\n`, "say"); setSay(call.text); }
            await perform(call);
            setSay("");
          });
        }
      },
      done: d => {
        finish(d);
        void queue.then(() => { if (alive.current) setBusy(false); });
      },
    });
  }

  return (
    <Screen>
      <TitleBar>the office</TitleBar>
      <main className="grid min-h-0 grid-cols-[47fr_53fr] gap-[2ch]">
        <div className="grid min-h-0 grid-rows-[1fr_minmax(110px,28%)] gap-[18px]">
          <Panel name={FILE} active>
            <div ref={editor} className="absolute inset-x-[1ch] top-4 bottom-2.5" onKeyDown={onType}>
              <CodeEditor file={FILE} starter={STARTER} onRun={run} extensions={EXTENSIONS} />
            </div>
          </Panel>
          <Panel name={python === "loading" ? "output · starting python" : "output"}>
            <Output lines={lines} busy={busy} />
          </Panel>
        </div>
        <Panel name="office" active className="z-[7] bg-black">
          <canvas ref={still} width={704} height={608} style={{ ...FILL, filter: LENS }} />
          <div ref={feed} aria-hidden="true" style={{ ...FILL, overflow: "hidden", filter: LENS, visibility: signal ? undefined : "hidden" }} />
          <div aria-hidden="true" style={{ ...FILL, pointerEvents: "none", background: GLASS }} />
          <p className="osd pointer-events-none" style={{ position: "absolute", left: 12, bottom: 10, background: "rgb(6 16 8 / 0.7)", padding: "0 0.8ch" }}>0 office</p>
          {say && <p aria-live="polite" className="osd pointer-events-none text-ph-hi" style={{ position: "absolute", left: 12, top: 20, maxWidth: "70%", background: "rgb(6 16 8 / 0.9)", padding: "0 1ch" }}>ALGOBOT&gt; {say}</p>}
        </Panel>
      </main>
      <KeyBar active={active} keys={[{ key: "F5", label: "Run", onPress: run }, { key: "F7", label: muted ? "Sound on" : "Mute", onPress: toggleMute }, { key: "F9", label: "Leave PC", onPress: onLeave }]} />
    </Screen>
  );
}

const FILL = { position: "absolute", inset: 0, width: "100%", height: "100%" } as const;
/** an old security camera: washed out, turned up for a dark room */
const LENS = "saturate(.75) brightness(1.55) contrast(.96)";
/** and its tube: scan lines, dark corners */
const GLASS = "repeating-linear-gradient(to bottom, transparent 0 2px, rgb(0 0 0 / .26) 2px 3px), radial-gradient(ellipse at 50% 50%, transparent 55%, rgb(0 0 0 / .5) 100%)";
