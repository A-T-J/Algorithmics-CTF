import * as THREE from "three";
import type { RobotCommand } from "@/lib/heist/protocol";
import { CANCELLED, drain } from "@/lib/slice";
import { createKit } from "@/lib/three/kit";
import { precompile, precompileShadows, prepareModel, texturesOf, touchPrograms, uploadTextures } from "@/lib/three/prepare";
import { createEnvironment, createRenderer, FULLSCREEN_VERTEX, fullscreen } from "@/lib/three/renderer";
import { createSurfaces } from "@/lib/three/surfaces";
import { createRobot } from "./robot";
import { buildRooms } from "./rooms";

export interface MonitorHandle {
  /** Watch `room` live; `cracked` says which rooms are already open. */
  show(room: number, cracked: readonly boolean[]): void;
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
  dispose(): void;
}

const SNOW = 0.45;        // seconds of static when the view switches rooms
const FEED = 0.8;         // the cameras render at 80 % of the screen: CCTV is soft anyway
const ALARM = new THREE.Color(1, 0.12, 0.08);
const BUILDING = "monitor:build";

/**
 * Artificialslop's security monitor: four cameras on one old colour CRT. The rooms render
 * into quarters of one multisampled target; one full-screen pass turns that into the tube.
 * The rooms are built in slices and every shader compiled before the tube switches on (three/prepare.ts);
 * `parked`, it builds in smaller slices, to stay out of the way of the page it is hidden behind.
 */
export function createMonitor(host: HTMLElement, { reducedMotion = false, parked = false } = {}): MonitorHandle {
  const renderer = createRenderer(host);
  const manager = new THREE.LoadingManager();
  let loaded!: () => void;
  const allLoaded = new Promise<void>(resolve => { loaded = resolve; });
  manager.onLoad = () => loaded();
  manager.itemStart(BUILDING);                       // done only once the build has asked for every texture
  let readyAt: number | null = null;                 // the tube switches on once everything is in
  let active = true, disposed = false;
  const cancelled = () => disposed;

  const feed = new THREE.WebGLRenderTarget(4, 4, { samples: 4, type: THREE.HalfFloatType });
  feed.scissorTest = true;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      tFeed: { value: feed.texture }, uTexel: { value: new THREE.Vector2() },
      uTime: { value: 0 }, uLive: { value: 0 }, uStatic: { value: 0 }, uPower: { value: 0 },
      uLines: { value: 240 }, uAspect: { value: 1.5 },
    },
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform sampler2D tFeed;
      uniform vec2 uTexel;
      uniform float uTime, uLive, uStatic, uPower, uLines, uAspect;

      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float rbox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
      float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

      // each CCTV camera: a mild wide-angle barrel inside its quarter, corners stay in frame
      vec2 lens(vec2 uv, out vec2 cell, out vec2 local) {
        cell = floor(clamp(uv, 0.0, 0.9999) * 2.0);
        local = uv * 2.0 - cell - 0.5;
        vec2 src = 0.5 + local * (1.0 + 0.22 * dot(local, local)) / (1.0 + 0.22 * 0.5);
        return (cell + clamp(src, 0.004, 0.996)) * 0.5;
      }

      void main() {
        vec2 cc = vUv - 0.5;
        vec2 uv = vUv + cc * dot(cc, cc) * 0.05;                                  // curved glass
        float edge = rbox((uv - 0.5) * vec2(uAspect, 1.0), vec2(0.5 * uAspect, 0.5), 0.035);
        float glass = 1.0 - smoothstep(-0.002, 0.002, edge);

        // switch-on: a bright line that opens up
        float sy = mix(0.006, 1.0, smoothstep(0.25, 0.85, uPower));
        float sx = smoothstep(0.0, 0.25, uPower);
        vec2 p = (uv - 0.5) / vec2(max(sx, 0.001), sy) + 0.5;
        float on = step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0);

        // raster: one sample per scanline; the picture rolls while switching rooms
        float st = uStatic;
        float ly = p.y * uLines, li = floor(ly), dy = fract(ly) - 0.5;
        float jit = (hash(vec2(li, floor(uTime * 30.0))) - 0.5) * (0.0006 + st * 0.02);
        vec2 sp = vec2(p.x + jit, fract((li + 0.5) / uLines + st * st * 0.4));

        vec2 cell, local;
        vec2 f = lens(sp, cell, local);
        vec3 col = texture2D(tFeed, f).rgb;
        vec3 halo = 0.25 * (texture2D(tFeed, f + uTexel * vec2(3.0, 2.0)).rgb + texture2D(tFeed, f - uTexel * vec2(3.0, 2.0)).rgb
                          + texture2D(tFeed, f + uTexel * vec2(-3.0, 2.0)).rgb + texture2D(tFeed, f + uTexel * vec2(3.0, -2.0)).rgb);

        // camera: exposure, a little washed out, soft contrast, grain, lens vignette
        col = 1.0 - exp(-col * 0.95);
        col = mix(vec3(lum(col)), col, 0.85);
        col = mix(col, col * col * (3.0 - 2.0 * col), 0.35);
        col += (hash(gl_FragCoord.xy + fract(uTime * 7.31) * 113.0) - 0.5) * 0.04;
        col *= 1.0 - 0.45 * pow(clamp(length(local) * 1.3, 0.0, 1.0), 3.0);
        float cam = (cell.y > 0.5 ? 0.0 : 2.0) + cell.x;
        col *= abs(cam - uLive) < 0.5 ? 1.0 : 0.8;

        // electron beam: visible scanlines, bright lines get fatter; glow around bright things
        float w = mix(0.3, 0.55, clamp(lum(col), 0.0, 1.0));
        float beam = exp(-(dy * dy) / (2.0 * w * w));
        vec3 c = col * mix(1.0, beam * 1.45, 0.5);
        c += max(1.0 - exp(-halo * 1.15) - 0.55, 0.0) * 0.35;

        vec2 d = abs(p - 0.5);
        c *= 1.0 - max(step(d.x, 0.002), step(d.y, 0.002 * uAspect));             // seams between cameras
        float snow = hash(vec2(floor(p.x * uLines * uAspect), li) + fract(uTime * 3.7) * 271.0);
        c = mix(c, vec3(snow) * beam, st);
        c *= 0.97 + 0.03 * sin((p.y - uTime * 0.1) * 6.2831);                     // mains hum

        c = pow(max(c, 0.0), vec3(1.0 / 2.2));
        c *= mix(0.62, 1.0, smoothstep(0.85, 0.3, length(cc * vec2(1.0, 0.92))));   // tube shading
        c += vec3(0.025) * smoothstep(0.45, 0.0, length((vUv - vec2(0.78, 0.84)) * vec2(1.0, 1.7)));
        c *= 1.0 + (1.0 - smoothstep(0.6, 1.0, uPower)) * 2.0;
        gl_FragColor = vec4(c * glass * on, 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
  const pass = fullscreen(material);
  const U = material.uniforms;

  const surfaces = createSurfaces(renderer, manager);
  const kit = createKit();
  function* build() {
    const env = createEnvironment(renderer);
    yield;
    const world = yield* buildRooms(surfaces, kit, env.texture);
    return { env, world, rooms: world.rooms };
  }
  let w: ReturnType<typeof build> extends Generator<unknown, infer W> ? W | null : never = null;
  const releases: (() => void)[] = [];             // see precompileShadows
  let roomsIn!: () => void;
  const roomsBuilt = new Promise<void>(resolve => { roomsIn = resolve; });
  // AlgoBot's shaders compile (without blocking) before he walks in; every room is lit the same way
  const robot = createRobot(manager, async model => {
    await roomsBuilt;
    if (!w || disposed) return;
    const { scene, camera } = w.rooms[0];
    const [, release] = await Promise.all([prepareModel(renderer, model, camera, feed, scene), precompileShadows(renderer, scene, camera, model)]);
    if (disposed) release(); else releases.push(release);
  });

  function resize() {
    const wd = host.clientWidth, ht = host.clientHeight;
    if (!wd || !ht) return;
    renderer.setSize(wd, ht, false);
    const pr = renderer.getPixelRatio();
    feed.setSize(Math.round(wd * pr * FEED), Math.round(ht * pr * FEED));
    U.uTexel.value.set(1 / feed.width, 1 / feed.height);
    U.uLines.value = Math.round(ht / 2.5);
    U.uAspect.value = wd / ht;
    if (!w) return;
    for (const r of w.rooms) { r.camera.aspect = wd / ht; r.camera.updateProjectionMatrix(); }
    for (const r of w.rooms) r.light.shadow.needsUpdate = true;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  /* ---------- state ---------- */
  let live = -1, staticUntil = 0, frame = 0, alarmed = false;
  // what was asked before the rooms were built
  let pending: { room: number; cracked: readonly boolean[] } | null = null;
  let lightBase: { color: THREE.Color; intensity: number }[] = [];
  const restoreLight = (i: number) => { const r = w!.rooms[i]; r.light.color.copy(lightBase[i].color); r.light.intensity = lightBase[i].intensity; };
  const target = [0, 0, 0, 0], open = [0, 0, 0, 0];

  const clock = new THREE.Clock();
  let lastT = 0;
  const loop = () => {
    if (!w) return;
    const { rooms } = w;
    const t = clock.getElapsedTime(), now = performance.now() / 1000;
    const dt = Math.min(0.1, t - lastT);
    lastT = t;
    U.uTime.value = t;
    U.uStatic.value = Math.max(0, Math.min(1, (staticUntil - now) / SNOW));
    U.uPower.value = readyAt === null ? 0 : reducedMotion ? 1 : Math.min(1, (now - readyAt) / 0.9);

    const moving = robot.update(dt, now);
    rooms.forEach((r, i) => {
      if (open[i] !== target[i]) {                     // doors and lasers ease to their new state
        open[i] = target[i] > open[i] ? Math.min(target[i], open[i] + dt / 1.2) : Math.max(target[i], open[i] - dt / 1.2);
        r.setOpen(open[i] * open[i] * (3 - 2 * open[i]));
        r.light.shadow.needsUpdate = true;
      }
      r.tick(t, i === live);
    });
    if (alarmed && live >= 0) {
      rooms[live].light.color.copy(ALARM);
      rooms[live].light.intensity = lightBase[live].intensity * (0.75 + 0.45 * Math.max(0, Math.sin(t * 7)));
    }
    if (moving && live >= 0 && frame++ % 2 === 0) rooms[live].light.shadow.needsUpdate = true;

    const hw = Math.floor(feed.width / 2), hh = Math.floor(feed.height / 2);
    rooms.forEach((r, i) => {
      const x = (i % 2) * hw, y = i < 2 ? hh : 0;
      feed.viewport.set(x, y, hw, hh);
      feed.scissor.set(x, y, hw, hh);
      renderer.setRenderTarget(feed);
      renderer.shadowMap.needsUpdate = r.light.shadow.needsUpdate;
      renderer.render(r.scene, r.camera);
    });
    renderer.setRenderTarget(null);
    renderer.render(pass.scene, pass.camera);
  };

  function show(next: number, cracked: readonly boolean[]) {
    if (!w) { pending = { room: next, cracked }; return; }
    const { rooms } = w;
    cracked.forEach((c, i) => { target[i] = c ? 1 : 0; });
    if (next === live) return;
    const now = performance.now() / 1000;
    if (live >= 0) {
      if (alarmed) restoreLight(live);               // the alarm follows the live camera
      rooms[live].light.shadow.needsUpdate = true;   // AlgoBot's shadow leaves with him
      if (!reducedMotion) staticUntil = now + SNOW;
    }
    live = next;
    U.uLive.value = next;
    robot.enter(rooms[next], now, reducedMotion);
  }

  /* ---------- build, compile, upload; the tube switches on once everything is in ---------- */
  const built = (async () => {
    const budget = parked ? 8 : 24;
    w = await drain(build(), budget, cancelled);
    manager.itemEnd(BUILDING);
    roomsIn();
    const { rooms } = w;
    // only colour and intensity change for the alarm: adding lights or toggling shadows recompiles shaders
    lightBase = rooms.map(r => ({ color: r.light.color.clone(), intensity: r.light.intensity }));
    resize();
    const asked = pending as { room: number; cracked: readonly boolean[] } | null;   // set by show() meanwhile
    if (asked) { pending = null; show(asked.room, asked.cracked); }
    // every room draws into the feed, lit the same way; the tube draws to the canvas
    const shadows = Promise.all(rooms.map(r => precompileShadows(renderer, r.scene, r.camera)));
    await Promise.all([
      ...rooms.map(r => precompile(renderer, r.scene, r.camera, feed)),
      precompile(renderer, pass.scene, pass.camera, null),
    ]);
    for (const release of await shadows) if (disposed) release(); else releases.push(release);
    if (disposed) throw CANCELLED;
    await drain(touchPrograms(renderer), budget, cancelled);     // their first use, one at a time
    await allLoaded;                                 // textures and AlgoBot
    await drain(uploadTextures(renderer, new Set(rooms.flatMap(r => [...texturesOf(r.scene)]))), budget, cancelled);
    readyAt = performance.now() / 1000;
    if (active) renderer.setAnimationLoop(loop);
    else loop();                                     // paused: draw once anyway, so the picture is ready when it shows
  })();
  built.catch(e => { if (e !== CANCELLED) console.error("the cameras failed to start", e); });

  return {
    built,
    show,
    robot: {
      play: cmd => robot.play(cmd),
      setRate: r => robot.setRate(r),
      clear: () => robot.clear(),
    },
    alarm(on) {
      alarmed = on;
      if (!on && live >= 0 && w) restoreLight(live);
    },
    setActive(on) {
      active = on;
      if (readyAt === null) return;                 // the build starts the loop when it is done
      renderer.setAnimationLoop(on ? loop : null);
      if (!on) loop();
    },
    adopt(el) {
      if (el === host) return;
      ro.unobserve(host);
      host = el;
      el.appendChild(renderer.domElement);
      ro.observe(el);
      resize();
      if (readyAt !== null && !active) loop();      // the picture at its new size
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      renderer.setAnimationLoop(null);
      ro.disconnect();
      robot.dispose();
      for (const release of releases) release();
      w?.world.dispose();
      w?.env.dispose();
      surfaces.dispose();
      for (const m of Object.values(kit)) m.dispose();
      material.dispose();
      pass.dispose();
      feed.dispose();
      renderer.dispose();
      renderer.forceContextLoss();                   // also frees whatever a build cut short had made
      renderer.domElement.remove();
    },
  };
}
