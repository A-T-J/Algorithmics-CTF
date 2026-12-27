import * as THREE from "three";
import type { RobotCommand } from "@/lib/heist/protocol";
import { createLighting } from "@/lib/office/lighting";
import { REDRAW } from "@/lib/office/pagePicture";
import { createBot, type Bot } from "@/lib/prologue/bot";
import { footBlob } from "@/lib/prologue/set";
import { CANCELLED, drain } from "@/lib/slice";
import { createKit } from "@/lib/three/kit";
import { gpuDone, precompile, precompileScene, prepareModel, texturesOf, touchPrograms, uploadTextures, warmDraws } from "@/lib/three/prepare";
import { createEnvironment, createRenderer } from "@/lib/three/renderer";
import { createSurfaces } from "@/lib/three/surfaces";
import { createCameras } from "./cameras";
import { createRobot } from "./robot";
import { buildWing } from "./rooms";
import type { Robot, Wing } from "./types";

export interface MonitorHandle {
  /** Watch `room` live; `cracked` says which rooms are already open. */
  show(room: number, cracked: readonly boolean[]): void;
  /** Only this room's camera (0-3), filling the screen; null: all four. */
  pick(room: number | null): void;
  /** AlgoBot's command queue: `play` resolves when the command has played. */
  robot: { play(cmd: RobotCommand): Promise<void>; setRate(r: number): void; clear(): void };
  /** Tint the live room's light red (pulsing), or put it back. */
  alarm(on: boolean): void;
  /** Stop drawing while the monitor is hidden; the rooms keep their state. */
  setActive(on: boolean): void;
  /** Move into `host` (built ahead of time in another, see game/standby.ts). */
  adopt(host: HTMLElement): void;
  /** built, compiled and drawn once; rejects with CANCELLED if disposed first */
  readonly built: Promise<void>;
  /** the GPU was reset under it at some point */
  readonly lost: boolean;
  dispose(): void;
}

const BUILDING = "monitor:build";

/**
 * The security monitor for a page without an office: the rooms of the wing in a scene of their own, AlgoBot in
 * them, and the four cameras on their tube (cameras.ts). The rooms are built in slices and every shader compiled
 * before the tube switches on (three/prepare.ts); `parked`, it builds in smaller slices, to stay out of the way
 * of the page it is hidden behind.
 */
export function createMonitor(host: HTMLElement, { reducedMotion = false, parked = false } = {}): MonitorHandle {
  const renderer = createRenderer(host);
  const manager = new THREE.LoadingManager();
  let loaded!: () => void;
  const allLoaded = new Promise<void>(resolve => { loaded = resolve; });
  manager.onLoad = () => loaded();
  manager.itemStart(BUILDING);                       // done only once the build has asked for every texture
  const budget = parked ? 8 : 24, batch = parked ? 6 : 16;
  let ready = false;                                 // everything is in: the tube may be drawn
  let active = true, disposed = false, lost = false;
  const cancelled = () => disposed;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdde2e8);
  const lighting = createLighting(scene);
  const surfaces = createSurfaces(renderer, manager);
  const kit = createKit();

  /* ---------- reflections, only on what shines: on a matte surface they cost a lot and hardly show ---------- */
  let env: THREE.WebGLRenderTarget | null = null;
  const glossy = new Set<THREE.MeshStandardMaterial>();
  /** `more`: materials that are on no mesh yet, but will be */
  function reflect(root: THREE.Object3D, more: readonly THREE.Material[] = []) {
    const all = [...more];
    root.traverse(o => { const m = (o as THREE.Mesh).material; if (m) all.push(...[m].flat()); });
    for (const m of all as THREE.MeshStandardMaterial[]) {
      if (m.isMeshStandardMaterial && (m.metalness >= 0.5 || m.roughness <= 0.3)) { m.envMap = env!.texture; glossy.add(m); }
    }
  }

  /* ---------- the rooms ---------- */
  function* build() {
    env = (yield createEnvironment(renderer)) as THREE.WebGLRenderTarget;   // drain() waits for it
    const wing = yield* buildWing(surfaces, kit);
    scene.add(wing.group);
    reflect(wing.group, wing.materials);
    return wing;
  }
  let w: { wing: Wing; cameras: ReturnType<typeof createCameras> } | null = null;
  let roomsIn!: () => void;
  const roomsBuilt = new Promise<void>(resolve => { roomsIn = resolve; });
  // what was asked before the rooms were built
  let pending: { room: number; cracked: readonly boolean[] } | null = null;
  let alarmed = false;

  /* ---------- AlgoBot: loaded while the rooms are built, compiled (without blocking) before he walks in ---------- */
  const blob = footBlob();
  let body: Bot | null = null, robot: Robot | null = null;
  let rate = 1, noRobot = false;
  const early: { cmd: RobotCommand; done: () => void }[] = [];   // asked before he was loaded
  const dropEarly = () => { for (const j of early.splice(0)) j.done(); };
  const come = (room: number) => robot?.enter(room + 1, reducedMotion ? "now" : "walk");
  const made = createBot({
    scene,
    prepare: async model => {
      await roomsBuilt;
      if (disposed) throw CANCELLED;
      reflect(model);
      await prepareModel(renderer, model, w!.wing.rooms[0].camera, w!.cameras.feed, scene);
    },
    warm: model => warmDraws(renderer, scene, w!.wing.rooms[0].camera, w!.cameras.feed, cancelled, batch, model),
  }, blob).then(b => {
    if (disposed) return b.dispose();
    body = b;
    robot = createRobot(b, { reducedMotion });
    robot.setRate(rate);
    if (w!.cameras.live >= 0) come(w!.cameras.live);
    for (const { cmd, done } of early.splice(0)) void robot.play(cmd).then(done);
  }).catch(e => {                                    // the cameras still work without him
    noRobot = true;
    dropEarly();
    if (e !== CANCELLED) console.error("AlgoBot failed to load", e);
  });

  /* ---------- drawing ---------- */
  const clock = new THREE.Clock();
  function frame(force = false) {
    if (!w) return;
    const dt = Math.min(0.1, clock.getDelta()), now = performance.now() / 1000;
    robot?.update(dt);
    w.wing.update(dt, clock.elapsedTime, w.cameras.live);
    w.cameras.draw(dt, now, force);                  // draws only when the tube is due
  }
  const loop = () => frame();                        // three hands the loop a timestamp: not `force`

  function resize() {
    const wd = host.clientWidth, ht = host.clientHeight;
    if (!wd || !ht) return;
    renderer.setSize(wd, ht, false);
    w?.cameras.resize(wd, ht, renderer.getPixelRatio());       // every camera is drawn again
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  function show(room: number, cracked: readonly boolean[]) {
    if (!w) { pending = { room, cracked }; return; }
    const { wing, cameras } = w;
    cracked.forEach((open, i) => wing.setOpen(i, open));
    if (room === cameras.live) return;
    cameras.show(room);
    come(room);
  }

  /* ---------- the GPU was reset: three.js sends everything again, except what only ever existed there ---------- */
  const onLost = () => { lost = true; };
  const onRestored = () => {
    if (!w || disposed) return;
    const old = env!;
    void createEnvironment(renderer).then(fresh => {
      if (disposed) return fresh.dispose();
      env = fresh;
      for (const m of glossy) m.envMap = fresh.texture;
      old.dispose();
      resize();                                      // the feed came back empty
    });
  };
  renderer.domElement.addEventListener("webglcontextlost", onLost);
  renderer.domElement.addEventListener("webglcontextrestored", onRestored);

  /* ---------- build, compile, upload; the tube switches on once everything is in ---------- */
  const built = (async () => {
    const wing = await drain(build(), budget, cancelled);
    manager.itemEnd(BUILDING);
    const view = (room: number | null, alarm: number) => {
      if (room === null) for (const r of wing.rooms) r.group.visible = true;   // all of it: also so that every keypad goes on
      else wing.see(room);
      lighting.apply(1, alarm);
    };
    const cameras = createCameras(renderer, { scene, wing, busy: () => !!robot?.busy, view, reducedMotion });
    w = { wing, cameras };
    if (lost) onRestored();                          // the reflections were made before the reset
    roomsIn();
    resize();
    cameras.alarm(alarmed);
    const asked = pending as { room: number; cracked: readonly boolean[] } | null;   // set by show() meanwhile
    if (asked) { pending = null; show(asked.room, asked.cracked); }
    // one scene, drawn into the feed; the tube draws to the canvas. The spot under AlgoBot's feet is compiled by
    // itself: he may join the scene after it has been gone through.
    const { camera } = wing.rooms[0], { feed, pass } = cameras;
    const tube = precompile(renderer, pass.scene, pass.camera, null);
    const spot = precompile(renderer, blob, camera, feed, scene);
    await precompileScene(renderer, scene, camera, feed, budget, cancelled);
    await Promise.all([tube, spot]);
    if (disposed) throw CANCELLED;
    await drain(touchPrograms(renderer), budget, cancelled);     // their first use, one at a time
    await Promise.all([allLoaded, made]);            // textures and AlgoBot
    await drain(uploadTextures(renderer, texturesOf(scene)), budget, cancelled);
    feed.scissor.set(0, 0, 8, 8);                    // what the GPU does at each first draw, a few meshes at a time
    feed.viewport.set(0, 0, 8, 8);
    view(null, 0);                                   // every room on view (AlgoBot had his own first draw as he loaded)
    await warmDraws(renderer, scene, camera, feed, cancelled, batch);
    ready = true;
    frame();                                         // paused or not, so the picture is ready when it shows
    await gpuDone(renderer);
    if (active && !disposed) renderer.setAnimationLoop(loop);
  })();
  built.catch(e => { if (e !== CANCELLED) console.error("the cameras failed to start", e); });

  // someone is copying the picture (your monitor in the office shows it): the tube is on by now, not warming up
  renderer.domElement.addEventListener(REDRAW, () => {
    if (ready && !disposed) frame(true);
  });

  return {
    built,
    get lost() { return lost; },
    show,
    pick: room => w?.cameras.pick(room),
    robot: {
      play: cmd => {
        if (robot) return robot.play(cmd);
        if (noRobot || disposed) return Promise.resolve();
        return new Promise<void>(done => { early.push({ cmd, done }); });
      },
      setRate: r => { rate = r; robot?.setRate(r); },
      clear: () => { dropEarly(); robot?.clear(); },
    },
    alarm(on) {
      alarmed = on;
      w?.cameras.alarm(on);
    },
    setActive(on) {
      if (on === active) return;
      active = on;
      if (!ready) return;                           // the build starts the loop when it is done
      renderer.setAnimationLoop(on ? loop : null);
      if (on) frame();                              // at once: the picture may be of another size or room
    },
    adopt(el) {
      if (el === host) return;
      ro.unobserve(host);
      host = el;
      el.appendChild(renderer.domElement);
      ro.observe(el);
      resize();                                     // drawn at its new size when it shows, or when copied (REDRAW)
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      renderer.setAnimationLoop(null);
      ro.disconnect();
      roomsIn();                                    // AlgoBot may be waiting for them: let him give up
      dropEarly();
      robot?.dispose();
      body?.dispose();
      blob.geometry.dispose();
      blob.material.map?.dispose();
      blob.material.dispose();
      w?.cameras.dispose();
      w?.wing.dispose();
      env?.dispose();
      surfaces.dispose();
      for (const m of Object.values(kit)) m.dispose();
      renderer.dispose();
      renderer.forceContextLoss();                   // also frees whatever a build cut short had made
      renderer.domElement.remove();
    },
  };
}
