import * as THREE from "three";
import { createCameras } from "@/lib/game/cameras";
import { FLOORS, PASSAGES, WING } from "@/lib/game/map";
import type { MonitorHandle } from "@/lib/game/monitor";
import { adamsDesk } from "@/lib/game/adam";
import { buildWing } from "@/lib/game/rooms";
import type { Robot, Wing } from "@/lib/game/types";
import { createVisit, type Near, type Visit } from "@/lib/game/visit";
import { CANCELLED, drain } from "@/lib/slice";
import { floorMaps } from "@/lib/three/bake";
import { V } from "@/lib/three/builder";
import { gpuDone, precompile, precompileScene, precompileShadows, prepareModel, texturesOf, touchPrograms, uploadTextures, warmDraws } from "@/lib/three/prepare";
import { createGpuProfiler } from "@/lib/three/profiler";
import { createRenderer, disposeGeometries, HDR } from "@/lib/three/renderer";
import { createSurfaces } from "@/lib/three/surfaces";
import { loadRenderScale, saveRenderScale } from "@/lib/storage";
import { createFloorGrid } from "./collision";
import { createDev } from "./dev";
import { createOfficeEnvironment } from "./environment";
import { createExplore, type Explore, type ExploreState } from "./explore";
import { createLighting, type Lighting } from "./lighting";
import type { Crew } from "./player";
import { createMaterials } from "./materials";
import { createPost } from "./post";
import { createScreens, type ScreenPainter } from "./screens";
import { createSitting, type SeatState, type Sitting } from "./sitting";
import { createDrinking, type Drinking } from "./drinking";
import type { OfficeFonts } from "./textures";
import { SCREEN_SIZE } from "./props/crt";
import { buildOffice, createKits, ROOM, SCREEN, type Staffed } from "./world";

export type OfficeMode = "office" | "zoom" | "desk";

export interface OfficeOptions {
  /** CSS font families for his screen and for handwriting painted into textures (already loaded) */
  fonts: OfficeFonts;
  reducedMotion?: boolean;
  onMode?: (mode: OfficeMode) => void;
  /** walk around in third person instead of the fixed shot (V: fly camera); depth of field is off */
  explore?: boolean;
  /** explore only: called every frame after the camera moves */
  onExplore?: (state: ExploreState) => void;
  /** explore only: walk to the PC and press E to sit down, F9 to stand up (PlayScreen; see sitting.ts) */
  interact?: boolean;
  /** explore only: who you walk as (X Bot without one; null: nobody until setCrew) */
  crew?: Crew | null;
  /** explore only: the V fly camera; defaults to true (dev builds keep it, students walk) */
  fly?: boolean;
  /** interact only: the page the monitor shows once you sit (a fixed element covering the window) */
  overlay?: HTMLElement | null;
  /** interact only: what E does where the player stands now: sit down at the PC, try a lock, take the elevator */
  onPrompt?: (near: "pc" | Near["what"] | null) => void;
  /** interact only: the player is at this room's keypad (0-3), close up; null: stepping back from it */
  onLock?: (room: number | null) => void;
  /** interact only: the player came within reach of the water cooler (E: a drink, see drinking.ts), or left */
  onCooler?: (near: boolean) => void;
  /** interact only: sitting down / seated / standing up / walking again */
  onSeat?: (state: SeatState) => void;
  /** interact only: the page is showing (on the glass, or the whole window) */
  onScreen?: (shown: boolean) => void;
  /** interact only: about to get up from the PC; if the page has the picture (adopt), this is when it gives it back */
  onRise?: () => void;
  /** interact only: paints the page as it looks now, for your monitor in the 3D office (pagePicture.ts) */
  paintPage?: ScreenPainter;
  /** interact only: the page is there to be painted; the picture waits for it, for a while */
  pageReady?: Promise<unknown>;
  /** the picture is up: built, every shader compiled, your avatar on, fading in from black */
  onReady?: () => void;
  /**
   * Build it in the background (standby.ts): in small slices, drawing nothing and taking no input,
   * until adopt() puts it on the page.
   */
  parked?: boolean;
  /** explore only: these people still work here, and `play` tells what happens to them (lib/prologue); `me`: who walks, if it is known */
  story?: { staff: readonly [name: string, role: string][]; play: (stage: OfficeStage, me?: string) => OfficeStory };
}

/** What a story can use: the scene and everything in it that can move or change. */
export interface OfficeStage {
  scene: THREE.Scene;
  /** the office's own part of it: not drawn while you are in the rooms behind it */
  hall: THREE.Group;
  /** the story's own to move while it has the player frozen; the player's again afterwards */
  camera: THREE.PerspectiveCamera;
  materials: ReturnType<typeof createMaterials>["materials"];
  fonts: OfficeFonts;
  explore: Explore;
  staffed: Staffed;
  seat: { hip: THREE.Vector3; pivot: THREE.Vector3 };
  lighting: Lighting;
  /** the player, in the rooms behind the office */
  visit: Visit;
  /** what is in the vault; hidden while its door is shut */
  vault: THREE.Group;
  /** a model's shaders compile and its textures upload before it joins the scene */
  prepare: (model: THREE.Object3D) => Promise<unknown>;
  /** and once it has: its first draw, off screen (visible, or there is nothing to draw) */
  warm: (model: THREE.Object3D) => Promise<unknown>;
  /** built in the background, behind another page: a little at a time */
  readonly parked: boolean;
  /** blur what is not `at` this far from the camera (m), by `amount` (1 is a lot); no argument: all sharp */
  focus(at?: number, amount?: number): void;
  /** draw the office as `camera` sees it, now; the canvas keeps the picture until this task ends */
  snap(camera: THREE.PerspectiveCamera): HTMLCanvasElement;
}

export interface OfficeStory {
  /** this is who walks: whoever has the same face gives up their seat */
  cast(me: string): void;
  /** everyone is loaded */
  readonly ready: Promise<unknown>;
  /** the office is on screen: tell it. The picture waits for this */
  start(): Promise<unknown>;
  /** once a frame, after the player and their camera */
  update(dt: number, now: number): void;
  /** the player can sit down at the PC and get up (E, F9) */
  readonly free: boolean;
  /** while the player sits: draw the office every this many seconds, for a camera on their screen (0: not at all) */
  readonly feed: number;
  /** which camera that is: the office's own, or the four in the rooms behind it */
  readonly screen: "office" | "rooms";
  /** AlgoBot, once he is loaded */
  readonly robot: Robot | null;
  /** a frame of that was drawn */
  fed?(): void;
  dispose(): void;
}

export type { SeatState };

/** The rooms behind the office, for the page: it knows the game, the engine only the doors. */
export interface OfficeRooms {
  wing: Wing;
  /** which locks are open (rooms 0-3); `now`: that is how they were left */
  setOpened(opened: readonly boolean[], now?: boolean): void;
  /** red light in a room, or none */
  alarm(room: number | null): void;
  /** the alarm shut this room's lock (0-3): if you are behind it, you are back in the room. True if you were */
  bringBack(room: number): boolean;
  /** step back from the keypad */
  leave(): void;
  /** the four cameras on your PC, once the office's canvas is in the page (adopt) */
  monitor: MonitorHandle;
  /** the same picture, once, onto a canvas */
  still(to: HTMLCanvasElement): void;
}

export interface OfficeHandle {
  /** the body the player walks in, once it is there */
  readonly body: THREE.Object3D | null;
  /** zoom into his monitor and log in as this name */
  signIn(name: string): void;
  /** back to the office */
  signOut(): void;
  /** interact only: sit down at the PC (E near the chair) */
  sit(): void;
  /** interact only: stand up and walk again (F9) */
  stand(): void;
  /** interact only: the page changed while you were not in it; paint it on the monitor again */
  refreshScreen(): void;
  /** parked: move into `host`, take the page's own options (callbacks, overlay, who you are), and start */
  adopt(host: HTMLElement, opts?: Partial<OfficeOptions>): void;
  /** explore only: walk as this crew member (their avatar loads, then replaces whoever walked) */
  setCrew(crew: Crew): void;
  /** the office itself, for what a page adds to it (/dev/ambiance); filled once it is built */
  readonly scene: THREE.Scene;
  /** null until it is built */
  readonly rooms: OfficeRooms | null;
  /** built, compiled and drawn once (off screen if parked); rejects with CANCELLED if disposed first */
  readonly built: Promise<void>;
  /** the GPU was reset under it (driver crash, out of memory) at some point */
  readonly lost: boolean;
  dispose(): void;
}

const UP = V(0, 1, 0);

// over his shoulder, then into the monitor
const SHOT = { pos: V(-1.3, 1.74, 2.75), look: V(0.08, 0.95, -0.45), lens: -0.1 };
const END = { pos: SCREEN.clone().add(V(0, 0, 0.25)), look: SCREEN.clone() };
const PATH = new THREE.CatmullRomCurve3([SHOT.pos, V(-0.6, 1.36, 1.1), V(-0.2, 1.12, 0.32), END.pos]);
const ZOOM = 3.4, CROSS = 0.55;
const ease =(k: number) => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
const BUILDING = "office:build";
/** how long the fade-in waits for your avatar (and the page on your monitor) before going ahead without them */
const AVATAR_WAIT = 3000;
/** while your chair turns, its shadow is redrawn every this many frames: too soft to see the steps */
const SHADOW_EVERY = 2;
/** how dark corners get; on the bright walls of the rooms behind the office the same would look like smears */
const AO = 1.6;
/** ms per frame that is neither too slow nor room to spare: where the average starts */
const NEUTRAL = 17.5;

/**
 * The office. It is built in slices (lib/slice.ts) and every shader is compiled before the first
 * frame (three/prepare.ts), so the page never freezes while it loads; the picture fades up from black
 * once everything is in. Parked, it builds in the background and waits for adopt() (standby.ts).
 */
export function createOffice(host: HTMLElement, options: OfficeOptions): OfficeHandle {
  const opts: OfficeOptions = { ...options };           // adopt() brings the page's own callbacks
  const reduce = !!opts.reducedMotion;
  let parked = !!opts.parked, started = false, disposed = false;
  const cancelled = () => disposed;
  // The room never moves, so its shadows are drawn once (when he has loaded) with a wide soft blur.
  const renderer = createRenderer(host, THREE.VSMShadowMap);

  // the picture stays black until every texture is in, then fades up (no pop-in)
  const manager = new THREE.LoadingManager();
  let texturesIn!: () => void;
  const texturesDone = new Promise<void>(resolve => { texturesIn = resolve; });
  manager.onLoad = () => texturesIn();
  // The build asks for textures as it goes, in slices: without this, the first ones could finish before
  // the last are even asked for, and the manager would call it done too early.
  manager.itemStart(BUILDING);
  let readyAt: number | null = null;

  /* ---------- scene and light ---------- */
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8a8f94);
  const hall = new THREE.Group();                     // the office; the rooms behind it are next to it in the scene
  scene.add(hall);
  const lighting = createLighting(scene), ceilingLight = lighting.ceiling;
  ceilingLight.castShadow = true;                     // in the office only: the rooms' shadows are painted on their floors
  // 1024 with half the blur looks the same as 2048 (this soft), and redraws in 5 ms instead of 20 on a UHD 620
  ceilingLight.shadow.mapSize.set(1024, 1024);
  Object.assign(ceilingLight.shadow.camera, { left: -7, right: 7, top: 9.5, bottom: -9.5, near: 4, far: 12 });
  ceilingLight.shadow.radius = 4.5;
  ceilingLight.shadow.blurSamples = 8;
  ceilingLight.shadow.bias = -0.0006;

  const surfaces = createSurfaces(renderer, manager);  // the textures start downloading now

  /* ---------- render target ---------- */
  const depth = new THREE.DepthTexture(4, 4);
  depth.type = THREE.UnsignedIntType;
  const hdr = new THREE.WebGLRenderTarget(4, 4, {
    ...HDR, samples: 2, depthTexture: depth,       // 4x costs ~11% more on a UHD 620 for no visible gain here
    minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true,
  });

  /* ---------- camera ---------- */
  const camera = new THREE.PerspectiveCamera(40, 2, 0.02, 60);
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  let VW = 1, VH = 1, PR = 1;
  let debugView: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null, pinned = false;

  /* ---------- the office itself: built in slices ---------- */
  let pendingCrew: Crew | null = null, crewId = opts.crew?.id ?? null;   // who walks, or is on the way
  // a body's shaders compile (without blocking) and its textures upload before it joins the scene
  const prepareBody = (model: THREE.Object3D) => prepareModel(renderer, model, camera, hdr, scene);

  function* build() {
    // The office's own reflections, only on glossy things (see below). On every surface they cost
    // ~17 ms a frame on an Intel UHD 620; matte surfaces get the same light from a hemisphere instead.
    const env = (yield createOfficeEnvironment(renderer)) as THREE.WebGLRenderTarget;   // drain() waits for it
    const { materials: M, textures } = createMaterials(surfaces, opts.fonts);
    yield;
    const kits = yield* createKits(opts.fonts, surfaces, !!opts.story);
    const screens = createScreens(opts.fonts.mono, opts.interact ? SCREEN_SIZE : null);
    const screenMat = new THREE.MeshBasicMaterial({ map: screens.monitor, color: new THREE.Color().setScalar(2.2) });   // brighter than white, so it glows
    const office = yield* buildOffice(hall, M, kits, screenMat, opts.story?.staff);
    const wing = opts.story ? yield* buildWing(surfaces, M) : null;   // the login page's office has nothing behind the door
    if (wing) {
      yield;
      const his = adamsDesk(wing.vault, M, kits, opts.fonts);
      kits.materials.push(...his.materials);          // thrown away with the rest
      kits.textures.push(...his.textures);
      scene.add(wing.group);
    }
    const statics: THREE.Mesh[] = [];                 // all of it, before anyone is in it
    scene.traverse(o => { if ((o as THREE.Mesh).isMesh) statics.push(o as THREE.Mesh); });
    hall.add(kits.exterior.group);                   // after it: nobody walks out there
    const glossy: THREE.MeshStandardMaterial[] = [];
    for (const m of [...Object.values(M), ...kits.materials, ...(wing?.materials ?? [])] as THREE.MeshStandardMaterial[]) {
      if (m.isMeshStandardMaterial && (m.metalness >= 0.5 || m.roughness <= 0.3)) { m.envMap = env.texture; glossy.push(m); }   // metal, glass, glazed mug
      // 8x anisotropic filtering on a room seen at grazing angles costs ~3 ms a frame on a UHD 620; 4x looks the same
      for (const t of [m.map, m.normalMap, m.roughnessMap, m.aoMap, m.emissiveMap]) if (t) t.anisotropy = Math.min(t.anisotropy, 4);
    }

    // baked contact shadows and light pools on the floor, light glow on the ceiling
    const { aoTex, lightTex } = floorMaps(office.layout, ROOM);
    const ceilLight = lightTex.clone();
    ceilLight.flipY = false;                            // the ceiling plane faces down, so its rows run the other way
    Object.assign(M.carpet, { aoMap: aoTex, lightMap: lightTex, lightMapIntensity: 0.9 });
    Object.assign(M.ceil, { lightMap: ceilLight, lightMapIntensity: 2.6 });   // stands in for light bounced up off the room
    M.carpet.needsUpdate = M.ceil.needsUpdate = true;
    yield;

    const toCam = SHOT.pos.clone().sub(office.mug.position);
    office.mug.rotation.y = Math.atan2(-toCam.z, toCam.x);   // so the camera can read it

    const post = createPost(hdr.texture, depth, screens.desk);
    // what you can walk into, worked out once from everything that stands still
    const { rooms, low, high, vault } = FLOORS, map = { x0: ROOM.x0, x1: WING.x1, z0: ROOM.z0, z1: Math.max(ROOM.z1, WING.z1) };
    const grid = opts.explore ? yield* createFloorGrid(statics, map, ROOM.h, PASSAGES, [ROOM, ...rooms, low, high, vault]) : null;

    // No pause from here on: what follows adds listeners and loads, and is only ever undone by dispose().
    // the fired dev at his desk; in interact mode the one at the desk is you, sitting down yourself
    const dev = opts.interact ? null : createDev(scene, M.devBody, M.devJoint, office.seat);
    const who = pendingCrew ?? opts.crew;
    pendingCrew = null;
    const explore = grid ? createExplore(scene, camera, renderer.domElement, grid, opts.fly ?? true, who, prepareBody, !parked) : null;
    if (office.staffed) scene.add(office.staffed.doors.room1);         // seen from both sides, so it stays when `hall` is hidden
    const visit = wing && explore && grid && office.staffed ? createVisit({
      camera, explore, grid, wing, lighting, office: hall, leaf: office.staffed.doors.room1, reducedMotion: reduce,
      onNear: () => prompt(), onLock: room => opts.onLock?.(room),
    }) : null;
    const cameras: ReturnType<typeof createCameras> | null = wing && createCameras(renderer, {
      scene, wing, reducedMotion: reduce,
      busy: (): boolean => !!w?.story?.robot?.busy,
      view: (room, red) => { if (room !== null) visit?.aim(room, red); },
    });
    const story = opts.story && explore && visit && office.staffed ? opts.story.play({
      scene, hall, visit, vault: wing!.vault, camera, materials: M, fonts: opts.fonts, explore, staffed: office.staffed, seat: office.seat, prepare: prepareBody, snap,
      warm: model => warmDraws(renderer, scene, camera, hdr, cancelled, 4, model),
      get parked() { return parked; },
      lighting,
      focus(at = 1, amount = 0) { post.uniforms.uFocus.value = at; post.uniforms.uAperture.value = amount * hdr.height * 0.003; },
    }, who?.id) : null;
    return { env, glossy, M, textures, kits, screens, screenMat, office, aoTex, lightTex, ceilLight, post, dev, explore, story, wing, visit, cameras };
  }
  let w: ReturnType<typeof build> extends Generator<unknown, infer W> ? W | null : never = null;
  let sitting: Sitting | null = null;
  let drinking: Drinking | null = null;
  let releaseShadows = () => {};                    // see precompileShadows

  function snap(from: THREE.PerspectiveCamera) {
    renderer.setRenderTarget(hdr);
    renderer.render(scene, from);
    w!.post.setCamera(from);
    w!.post.uniforms.uFade.value = 0;
    w!.post.render(renderer, true);
    return renderer.domElement;
  }

  function setShot(k: number, t: number) {
    const e = ease(k);
    const pos = PATH.getPoint(e), look = SHOT.look.clone().lerp(END.look, e);
    const wgt = reduce ? 0 : 1 - e;                    // the mouse swing fades out as the camera heads in
    if (wgt > 0) {
      const yaw = (mouse.sx * 0.1 + Math.sin(t * 0.23) * 0.006) * wgt;
      pos.sub(look).applyAxisAngle(UP, yaw).add(look);
      pos.y += (-mouse.sy * 0.12 + Math.sin(t * 0.31) * 0.008) * wgt;
    }
    if (debugView) { pos.copy(debugView.pos); look.copy(debugView.look); }
    camera.position.copy(pos);
    camera.lookAt(look);
    camera.setViewOffset(VW, VH, (debugView ? 0 : SHOT.lens * (1 - e)) * VW, 0, VW, VH);
    if (w) {
      w.post.uniforms.uFocus.value = camera.position.distanceTo(SCREEN);     // his monitor is always in focus
      w.post.setCamera(camera);
    }
  }

  /* ---------- resolution follows the frame rate ---------- */
  let res = loadRenderScale();                      // where it settled last time, so it doesn't start slow and find out again
  const sizeTargets = () => {
    const wd = Math.max(1, Math.round(VW * PR * res)), ht = Math.max(1, Math.round(VH * PR * res));
    hdr.setSize(wd, ht);
    if (!w) return;
    w.post.setSize(wd, ht);
    w.post.uniforms.uAperture.value = opts.explore ? 0 : ht * 0.003;   // blur in render-target pixels: same look at every size and scale
  };

  function resize() {
    const wd = host.clientWidth, ht = host.clientHeight;
    if (!wd || !ht) return;
    VW = wd; VH = ht; PR = renderer.getPixelRatio();
    renderer.setSize(wd, ht, false);
    sizeTargets();
    camera.aspect = wd / ht;
    camera.updateProjectionMatrix();
    if (!w) return;
    const U = w.post.uniforms;
    w.screens.resize(wd, ht, PR);
    U.tDesk.value = w.screens.desk;
    U.uAspect.value = wd / ht;
    U.uLines.value = Math.round(ht / 3);
    if (sitting?.landed) w.cameras?.resize(wd, ht, PR);
    if (started && !sitting?.landed) { clearTimeout(repaint); repaint = setTimeout(refreshScreen, 200); }   // the page's shape changed too
  }
  let repaint: ReturnType<typeof setTimeout> | undefined;
  function refreshScreen() {
    if (!w || !opts.paintPage || disposed) return;
    try {
      w.screens.show(opts.paintPage, VW / VH);
    } catch (e) {
      console.warn("the page could not be painted on the monitor", e);   // an old browser: a dark screen, not a stuck game
    }
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  /* ---------- input ---------- */
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    mouse.x = (e.clientX / innerWidth) * 2 - 1;
    mouse.y = (e.clientY / innerHeight) * 2 - 1;
  };
  const onLeave = () => { mouse.x = mouse.y = 0; };
  addEventListener("pointermove", onMove);
  document.documentElement.addEventListener("pointerleave", onLeave);

  /* ---------- state ---------- */
  let mode: OfficeMode = "office", zoomAt = 0, pendingSignIn: string | null = null;
  const setMode = (m: OfficeMode) => { mode = m; opts.onMode?.(m); };

  /* ---------- interact: E at the PC, a lock or the elevator; F9 to stand up (sitting.ts, game/visit.ts) ---------- */
  let atPc = false;
  const prompt = () => opts.onPrompt?.(w?.visit?.near?.what ?? (atPc ? "pc" : null));
  const onInteractKey = (e: KeyboardEvent) => {
    if (!sitting || e.repeat || e.ctrlKey || e.metaKey || e.altKey || w?.story?.free === false) return;
    const now = performance.now() / 1000;
    if (e.code === "KeyE") {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (w?.visit?.busy || w?.visit?.act()) return;
      sitting.sit(now);                          // only walking, near the chair, not flying
      drinking?.drink();                         // or near the water cooler
    } else if (e.code === "F9" && sitting.landed) {
      e.preventDefault();
      stand();
    }
  };
  function stand() {
    if (!sitting?.landed) return;
    opts.onRise?.();
    sitting.stand(performance.now() / 1000);
  }

  /* ---------- dev tools: __office in the console ---------- */
  const gpu = process.env.NODE_ENV !== "production" ? createGpuProfiler(renderer.getContext() as WebGL2RenderingContext) : null;

  /* ---------- loop ---------- */
  let clock: THREE.Clock | null = null;
  let lastT = 0, frameMs = NEUTRAL, adjustAt = 0, best = 1, retryAt = 0, probed = false, slow: { res: number; floor: number } | null = null, shadowsFor: unknown = null, turned = 0;

  // The room's shadow map, drawn on its own (a camera that sees nothing) and without you: this kind of map
  // also takes in whatever only receives shadows, so your shadow would stay behind on the carpet when you left.
  const blind = new THREE.PerspectiveCamera(1, 1, 0.01, 0.02), nowhere = new THREE.WebGLRenderTarget(1, 1);
  blind.position.y = -1000;
  function drawShadows() {
    hall.visible = true;
    w?.explore?.setBodyShown(false);
    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(nowhere);
    renderer.render(scene, blind);
    w?.explore?.setBodyShown(true);
  }

  let fedAt = 0;
  function frame() {
    if (!w) return;
    const { screens, post, explore, dev, story, visit, cameras } = w, U = post.uniforms, seated = !!sitting?.landed;
    if (seated) {                                  // the CTF's page is the whole window; save the CPU/GPU for Python
      const at = performance.now() / 1000;
      if (!story?.feed || at - fedAt < story.feed - 0.004) return;
      fedAt = at;
    }
    const t = clock ? clock.getElapsedTime() : 0, now = performance.now() / 1000;
    const gap = t - lastT, dt = Math.min(0.1, gap);
    lastT = t;
    U.uTime.value = t;
    U.uFade.value = readyAt === null ? 1 : Math.max(0, 1 - (now - readyAt) / 1.2);

    const follow = 1 - Math.exp(-dt * 3);           // the camera follows the mouse softly
    mouse.sx += (mouse.x - mouse.sx) * follow;
    mouse.sy += (mouse.y - mouse.sy) * follow;

    screens.update(now, mode === "office" ? null : zoomAt);
    if (explore) {
      drinking?.restore();
      explore.update(dt);
      sitting?.update(dt, now);
      drinking?.update(dt, story?.free !== false);
      const filming = seated && story?.screen === "rooms" ? cameras : null;      // the PC shows the rooms' cameras: nothing of the office
      visit?.update(dt, t, filming?.live ?? -1);
      story?.update(dt, now);
      if (filming) {
        filming.draw(dt, now);
        story?.fed?.();
        return;
      }
      if (seated) visit?.aim(null);
      else visit?.aim();
      if (visit) post.aoUniforms.uStrength.value = seated ? AO : THREE.MathUtils.lerp(AO, AO * 0.4, visit.inside);
      post.setCamera(camera);
      opts.onExplore?.(explore.state);
    } else if (mode === "office") setShot(0, t);
    else {
      setShot(Math.min(1, (now - zoomAt) / (reduce ? 0.01 : ZOOM)), t);
      U.uMix.value = Math.min(1, Math.max(0, (now - zoomAt - ZOOM + 0.25) / CROSS));
      if (mode === "zoom" && U.uMix.value >= 1) setMode("desk");
    }

    gpu?.poll();
    const live = U.uMix.value < 1;
    if (live) {
      // not the gap after sitting at the PC or in another tab, and one long frame is a hitch, not a slow laptop
      if (gap < 0.25 && !seated) frameMs += (Math.min(45, dt * 1000) - frameMs) * 0.03;
      if (clock && now > adjustAt && !debugView && !pinned && !seated) {
        // a scale that was too slow isn't tried again for a while, or it would go up and down (and stutter) for ever
        // (a smooth 60 is 16.7 ms; one frame in twelve missed is already 18)
        const was = res;
        if (frameMs > 18) {
          slow ??= { res, floor: 0 };
          if (slow.floor) {                          // back at the scale it came from: slower than at the lowest?
            const pixels = frameMs > slow.floor * 1.15;
            if (pixels) res = 0.6;
            adjustAt = now + (pixels ? 60 : 300);
            slow = null;
          } else if (res > 0.6) {
            best = Math.max(0.6, res - 0.05);
            retryAt = now + 60;
            res = Math.max(0.6, res - 0.1);
          } else if (slow.res > 0.6 || !probed) {
            // As low as it goes and still slow. Maybe it isn't the pixels (on a low battery the browser stops every
            // page at 30 frames a second), and then it may as well be sharp: go back up and see.
            slow.floor = frameMs;
            res = slow.res > 0.6 ? slow.res : 1;     // (it started that low, as remembered: once a visit)
            probed = true;
          }
        } else {
          slow = null;
          if (frameMs < 17.1) res = Math.min(now > retryAt ? 1 : best, res + 0.05);
        }
        if (res !== was) {
          sizeTargets();
          frameMs = NEUTRAL;                         // judge the new scale by its own frames
          adjustAt = Math.max(adjustAt, now + 1.5);
          if (!slow) saveRenderScale(res);           // only what turned out smooth is worth starting from next time
        }
      }
      // the page on it glows less, and less still up close, or it would dim as the real one fades in over it (sitting.ts)
      if (opts.interact) w.screenMat.color.setScalar(1.35 + 0.25 * THREE.MathUtils.smoothstep(camera.position.distanceTo(SCREEN), 0.65, 1.2));
      dev?.pose(t, screens.typing(now));
      // the room's shadows are drawn once (with him, once he's in), and again while your chair turns
      const casters = dev ? dev.model : scene;
      if (sitting?.moving) turned++;
      if (shadowsFor !== casters || turned >= SHADOW_EVERY || (turned && !sitting?.moving)) {   // the last one once it stops
        gpu?.mark("shadows");
        drawShadows();
        shadowsFor = casters;
        turned = 0;
      }
      gpu?.mark("scene");
      renderer.setRenderTarget(hdr);
      renderer.render(scene, camera);
    }
    post.render(renderer, live, gpu?.mark);
    gpu?.mark(null);
    if (seated) story?.fed?.();
  }

  /** On screen: input on, the page's sitting controls, the loop running; fades up once your avatar is on. */
  function start() {
    if (started || !w || disposed) return;
    started = true;
    w.explore?.setActive(true);
    if (opts.interact && w.explore) {
      const o = opts;
      sitting = createSitting({
        camera, explore: w.explore, chair: w.office.chair, seat: w.office.seat, overlay: o.overlay,
        size: () => ({ w: VW, h: VH }), reduce,
        onPrompt: v => { atPc = v; prompt(); }, onSeat: s => o.onSeat?.(s), onScreen: v => o.onScreen?.(v), onRise: refreshScreen,
      });
      drinking = createDrinking({
        scene: hall, camera, explore: w.explore, materials: w.M, water: w.kits.walls.materials.water,
        reduce, onPrompt: v => o.onCooler?.(v),
      });
      addEventListener("keydown", onInteractKey);
    }
    clock = new THREE.Clock();
    lastT = 0;
    adjustAt = performance.now() / 1000 + 2.5;
    renderer.setAnimationLoop(frame);
    const ready = w.explore ? Promise.race([Promise.all([w.explore.avatarReady, opts.pageReady]), new Promise(r => setTimeout(r, AVATAR_WAIT))]) : Promise.resolve();
    Promise.all([ready, w.story?.start()]).then(() => {
      if (disposed) return;
      refreshScreen();
      readyAt = performance.now() / 1000;
      opts.onReady?.();
    });
  }

  /* ---------- the GPU was reset ---------- */
  // three.js sends everything again by itself, except what only ever existed on the GPU: the reflections and the shadows
  let lost = false;
  const onLost = () => { lost = true; };
  const onRestored = () => {
    if (!w || disposed) return;
    const { env, glossy } = w;
    void createOfficeEnvironment(renderer).then(fresh => {
      if (!w || disposed) return fresh.dispose();
      for (const m of glossy) m.envMap = fresh.texture;
      w.env = fresh;
      env.dispose();
      shadowsFor = null;
    });
  };
  renderer.domElement.addEventListener("webglcontextlost", onLost);
  renderer.domElement.addEventListener("webglcontextrestored", onRestored);

  /* ---------- build, compile, upload, one frame off screen; then start (or wait to be adopted) ---------- */
  const built = (async () => {
    const budget = () => (parked ? 8 : 40);         // in the background, slices short enough not to drop the page's frames
    w = await drain(build(), budget, cancelled);
    manager.itemEnd(BUILDING);
    if (lost) onRestored();                         // the reflections were made before the reset
    resize();                                       // the targets the build just made
    document.fonts.load(`30px ${opts.fonts.mono}`).then(() => w?.screens.redraw(), () => {});
    if (gpu) {
      Object.assign(window, {
        __office: {
          gpu: gpu.ms, renderer, uniforms: w.post.uniforms, ao: w.post.aoUniforms, scene, hdr, lighting, explore: w.explore, visit: w.visit, wing: w.wing, cameras: w.cameras, story: w.story,
          get res() { return res; },
          /** pin the render scale (0.6-1), or undefined to let it follow the frame rate again */
          fixRes(v?: number) { pinned = v !== undefined; if (v) { res = v; sizeTargets(); } },
          /** look from (x, y, z) at (lx, ly, lz); view() goes back to the normal shot */
          view(x?: number, y?: number, z?: number, lx = 0, ly = 0.9, lz = -0.4) {
            if (w?.explore) { if (x !== undefined) w.explore.flyTo(V(x, y!, z!), V(lx, ly, lz)); return; }   // fly camera: jump there
            debugView = x === undefined ? null : { pos: V(x, y!, z!), look: V(lx, ly, lz) };
          },
        },
      });
    }

    // every program the first frame needs, compiled in parallel without blocking the page
    if (w.explore) w.explore.update(0); else setShot(0, 0);   // the first camera, for the compile
    const [, release] = await Promise.all([
      precompileScene(renderer, scene, camera, hdr, budget, cancelled),
      precompileShadows(renderer, scene, ceilingLight.shadow.camera),
      w.post.compile(renderer),
      w.cameras && precompile(renderer, w.cameras.pass.scene, w.cameras.pass.camera, null),
    ]);
    releaseShadows = release;
    if (disposed) throw CANCELLED;
    await drain(touchPrograms(renderer), budget, cancelled);   // their first use, one at a time
    // the textures, uploaded one by one instead of all inside the first frame
    await texturesDone;
    await drain(uploadTextures(renderer, texturesOf(scene)), budget, cancelled);

    // Everything drawn once off screen, a little at a time; then one whole frame, black, with the shadows
    // and the post passes. Nothing is left for the GPU to do for the first time once the picture shows.
    await warmDraws(renderer, scene, camera, hdr, cancelled, parked ? 4 : 12);
    frame();
    await gpuDone(renderer);
    if (disposed) throw CANCELLED;
    if (pendingSignIn) { signIn(pendingSignIn); pendingSignIn = null; }
    if (!parked) start();
  })();
  built.catch(e => { if (e !== CANCELLED) console.error("the office failed to build", e); });

  function signIn(name: string) {
    if (!w) { pendingSignIn = name; return; }
    if (mode !== "office") return;
    w.screens.signIn(name);
    zoomAt = performance.now() / 1000;
    setMode("zoom");
  }

  /** the four cameras, as the CTF's page knows them (game/monitor.ts), but filming the real rooms */
  function roomsOf({ wing, visit, cameras }: NonNullable<typeof w>): OfficeRooms | null {
    if (!wing || !visit || !cameras) return null;
    const robot = () => w?.story?.robot;
    return {
      wing,
      setOpened: (v, now) => visit.setOpened(v, now),
      alarm: room => visit.alarm(room),
      bringBack(room) {
        const back = visit.bringBack(room);
        if (back) readyAt = performance.now() / 1000;      // no jump: the picture fades up again
        return back;
      },
      leave: () => visit.leave(),
      monitor: {
        show: room => cameras.show(room),
        pick: room => cameras.pick(room),
        robot: {
          play: cmd => robot()?.play(cmd) ?? Promise.resolve(),
          setRate: r => robot()?.setRate(r),
          clear: () => robot()?.clear(),
        },
        alarm: on => { cameras.alarm(on); visit.alarm(on ? cameras.live : null); },
        setActive() {}, adopt() {}, dispose() {},      // it is the office's canvas: PlayScreen moves it, sitting down starts it
        built: Promise.resolve(), lost: false,
      },
      still(to) {
        const g = to.getContext("2d");
        if (!g || disposed) return;
        cameras.resize(to.width, to.height, 1);
        cameras.draw(0, performance.now() / 1000, true);
        g.drawImage(renderer.domElement, 0, 0, to.width, to.height);
        if (sitting?.landed) cameras.resize(VW, VH, PR);
      },
    };
  }
  let rooms: OfficeRooms | null = null;

  const handle: OfficeHandle = {
    scene,
    get body() { return w?.explore?.model ?? null; },
    get rooms() { return rooms ??= w && roomsOf(w); },
    built,
    get lost() { return lost; },
    signIn,
    refreshScreen,
    signOut() {
      if (!w || mode === "office") return;
      w.screens.signOut();
      w.post.uniforms.uMix.value = 0;
      setMode("office");
    },
    sit() { sitting?.sit(performance.now() / 1000); },
    stand,
    adopt(el, patch = {}) {
      Object.assign(opts, patch);
      if (el !== host) {
        ro.unobserve(host);
        host = el;
        el.appendChild(renderer.domElement);
        ro.observe(el);
        resize();
      }
      if (patch.crew) handle.setCrew(patch.crew);
      parked = false;
      built.then(start, () => {});                  // now, or as soon as the build is done
    },
    setCrew(crew) {
      if (crew.id === crewId) return;
      crewId = crew.id;
      if (w?.explore) { void w.explore.setCrew(crew); w.story?.cast(crew.id); }
      else pendingCrew = crew;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(repaint);
      renderer.setAnimationLoop(null);
      ro.disconnect();
      removeEventListener("keydown", onInteractKey);
      drinking?.dispose();
      removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      if (gpu) delete (window as { __office?: unknown }).__office;
      if (w) {
        w.story?.dispose();
        w.explore?.dispose();
        w.dev?.dispose();
        w.cameras?.dispose();
        w.wing?.dispose();
        for (const mat of [...Object.values(w.M), ...w.kits.materials, w.screenMat]) mat.dispose();
        for (const tex of [...w.textures, ...w.kits.textures, w.aoTex, w.lightTex, w.ceilLight]) tex.dispose();
        w.screens.dispose();
        w.post.dispose();
        w.env.dispose();
      }
      releaseShadows();
      disposeGeometries(scene);
      surfaces.dispose();
      hdr.dispose();
      nowhere.dispose();
      depth.dispose();
      renderer.dispose();
      renderer.forceContextLoss();                  // also frees whatever a build cut short had made
      renderer.domElement.remove();
    },
  };
  return handle;
}
