import * as THREE from "three";
import { floorMaps } from "@/lib/three/bake";
import { V } from "@/lib/three/builder";
import { createGpuProfiler } from "@/lib/three/profiler";
import { createRenderer, disposeGeometries } from "@/lib/three/renderer";
import { createSurfaces } from "@/lib/three/surfaces";
import { createDev } from "./dev";
import { createOfficeEnvironment } from "./environment";
import { createExplore, type ExploreState } from "./explore";
import type { Crew } from "./player";
import { createMaterials } from "./materials";
import { createPost } from "./post";
import { createScreens } from "./screens";
import { createSitting, type SeatState } from "./sitting";
import type { OfficeFonts } from "./textures";
import { buildOffice, createKits, ROOM, SCREEN } from "./world";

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
  /** explore only: who you walk as (X Bot without one) */
  crew?: Crew;
  /** explore only: the V fly camera; defaults to true (dev builds keep it, students walk) */
  fly?: boolean;
  /** interact only: the page the monitor shows once you sit (a fixed element covering the window) */
  overlay?: HTMLElement | null;
  /** interact only: the player came within reach of the chair, or left */
  onPrompt?: (near: boolean) => void;
  /** interact only: sitting down / seated / standing up / walking again */
  onSeat?: (state: SeatState) => void;
  /** interact only: the page is showing (on the glass, or the whole window) */
  onScreen?: (shown: boolean) => void;
}

export type { SeatState };

export interface OfficeHandle {
  /** zoom into his monitor and log in as this name */
  signIn(name: string): void;
  /** back to the office */
  signOut(): void;
  /** interact only: sit down at the PC (E near the chair) */
  sit(): void;
  /** interact only: stand up and walk again (F9) */
  stand(): void;
  dispose(): void;
}

const UP = V(0, 1, 0);

// over his shoulder, then into the monitor
const SHOT = { pos: V(-1.3, 1.74, 2.75), look: V(0.08, 0.95, -0.45), lens: -0.1 };
const END = { pos: SCREEN.clone().add(V(0, 0, 0.25)), look: SCREEN.clone() };
const PATH = new THREE.CatmullRomCurve3([SHOT.pos, V(-0.6, 1.36, 1.1), V(-0.2, 1.12, 0.32), END.pos]);
const ZOOM = 3.4, CROSS = 0.55;
const ease =(k: number) => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;

export function createOffice(host: HTMLElement, opts: OfficeOptions): OfficeHandle {
  const reduce = !!opts.reducedMotion;
  // The room never moves, so its shadows are drawn once (when he has loaded) with a wide soft blur.
  const renderer = createRenderer(host, THREE.VSMShadowMap);

  // the picture stays black until every texture is in, then fades up (no pop-in)
  const manager = new THREE.LoadingManager();
  let readyAt: number | null = null;
  manager.onLoad = () => { readyAt = performance.now() / 1000; };

  /* ---------- scene and light ---------- */
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8a8f94);
  // The office's own reflections, only on glossy things (see below). On every surface they cost
  // ~17 ms a frame on an Intel UHD 620; matte surfaces get the same light from a hemisphere instead.
  const env = createOfficeEnvironment(renderer);
  scene.add(new THREE.HemisphereLight(0xf3f2ee, 0x6a6e76, 2.8));

  // the grid of ceiling panels, as one soft light from above and a little behind us (so the faces we see are lit)
  const ceilingLight = new THREE.DirectionalLight(0xfff3e4, 1.5);
  ceilingLight.position.set(1.5, 9, 6.5);
  ceilingLight.target.position.set(0, 0, -1.5);
  ceilingLight.castShadow = true;
  ceilingLight.shadow.mapSize.set(2048, 2048);
  Object.assign(ceilingLight.shadow.camera, { left: -7, right: 7, top: 9.5, bottom: -9.5, near: 4, far: 12 });
  ceilingLight.shadow.radius = 9;
  ceilingLight.shadow.blurSamples = 16;
  ceilingLight.shadow.bias = -0.0006;
  // daylight through the windows at the far end: cool, from the front
  const windowLight = new THREE.DirectionalLight(0xdbe7ff, 0.7);
  windowLight.position.set(-1, 2.2, -14);
  windowLight.target.position.set(0, 1, 0);
  scene.add(ceilingLight, ceilingLight.target, windowLight, windowLight.target);

  /* ---------- materials and the world ---------- */
  const surfaces = createSurfaces(renderer, manager);
  const { materials: M, textures } = createMaterials(surfaces, opts.fonts);
  const kits = createKits(opts.fonts);
  const screens = createScreens(opts.fonts.mono, !!opts.interact);
  const screenMat = new THREE.MeshBasicMaterial({ map: screens.monitor, color: new THREE.Color(2.2, 2.2, 2.2) });
  const office = buildOffice(scene, M, kits, screenMat);
  const statics: THREE.Mesh[] = [];                 // the office alone, before anyone is in it
  scene.traverse(o => { if ((o as THREE.Mesh).isMesh) statics.push(o as THREE.Mesh); });
  for (const m of [...Object.values(M), ...kits.materials] as THREE.MeshStandardMaterial[]) {
    if (m.isMeshStandardMaterial && (m.metalness >= 0.5 || m.roughness <= 0.3)) m.envMap = env.texture;   // metal, glass, glazed mug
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

  const toCam = SHOT.pos.clone().sub(office.mug.position);
  office.mug.rotation.y = Math.atan2(-toCam.z, toCam.x);   // so the camera can read it

  // the fired dev at his desk; in interact mode the one at the desk is you, sitting down yourself
  const dev = opts.interact ? null : createDev(scene, M.devBody, M.devJoint, office.seat);

  /* ---------- render target and post ---------- */
  const depth = new THREE.DepthTexture(4, 4);
  depth.type = THREE.UnsignedIntType;
  const hdr = new THREE.WebGLRenderTarget(4, 4, {
    samples: 2, type: THREE.HalfFloatType, depthTexture: depth,   // 4x costs ~11% more on a UHD 620 for no visible gain here
    minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true,
  });
  const post = createPost(hdr.texture, depth, screens.desk);
  const U = post.uniforms;

  /* ---------- camera ---------- */
  const camera = new THREE.PerspectiveCamera(40, 2, 0.02, 60);
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  let VW = 1, VH = 1, PR = 1;
  let debugView: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null, pinned = false;
  const explore = opts.explore ? createExplore(scene, camera, renderer.domElement, statics, opts.fly ?? true, opts.crew) : null;

  function setShot(k: number, t: number) {
    const e = ease(k);
    const pos = PATH.getPoint(e), look = SHOT.look.clone().lerp(END.look, e);
    const w = reduce ? 0 : 1 - e;                    // the mouse swing fades out as the camera heads in
    if (w > 0) {
      const yaw = (mouse.sx * 0.1 + Math.sin(t * 0.23) * 0.006) * w;
      pos.sub(look).applyAxisAngle(UP, yaw).add(look);
      pos.y += (-mouse.sy * 0.12 + Math.sin(t * 0.31) * 0.008) * w;
    }
    if (debugView) { pos.copy(debugView.pos); look.copy(debugView.look); }
    camera.position.copy(pos);
    camera.lookAt(look);
    camera.setViewOffset(VW, VH, (debugView ? 0 : SHOT.lens * (1 - e)) * VW, 0, VW, VH);
    U.uFocus.value = camera.position.distanceTo(SCREEN);     // his monitor is always in focus
    post.setCamera(camera);
  }

  /* ---------- resolution follows the frame rate ---------- */
  let res = 1;
  const sizeTargets = () => {
    const w = Math.max(1, Math.round(VW * PR * res)), h = Math.max(1, Math.round(VH * PR * res));
    hdr.setSize(w, h);
    post.setSize(w, h);
    U.uAperture.value = explore ? 0 : h * 0.003;                     // blur in render-target pixels: same look at every size and scale
  };

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    VW = w; VH = h; PR = renderer.getPixelRatio();
    renderer.setSize(w, h, false);
    sizeTargets();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    screens.resize(w, h, PR);
    U.tDesk.value = screens.desk;
    U.uAspect.value = w / h;
    U.uLines.value = Math.round(h / 3);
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

  document.fonts.load(`30px ${opts.fonts.mono}`).then(() => screens.redraw(), () => {});

  /* ---------- state ---------- */
  let mode: OfficeMode = "office", zoomAt = 0;
  const setMode = (m: OfficeMode) => { mode = m; opts.onMode?.(m); };

  /* ---------- interact: walk to the PC, E to sit, F9 to stand (sitting.ts) ---------- */
  const sitting = opts.interact && explore
    ? createSitting({
        camera, explore, chair: office.chair, seat: office.seat, screens, overlay: opts.overlay,
        size: () => ({ w: VW, h: VH }), reduce,
        onPrompt: opts.onPrompt, onSeat: opts.onSeat, onScreen: opts.onScreen,
      })
    : null;
  const onInteractKey = (e: KeyboardEvent) => {
    if (!sitting || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const now = performance.now() / 1000;
    if (e.code === "KeyE") {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      sitting.sit(now);                          // only walking, near the chair, not flying
    } else if (e.code === "F9" && sitting.landed) {
      e.preventDefault();
      sitting.stand(now);
    }
  };
  if (sitting) addEventListener("keydown", onInteractKey);

  /* ---------- dev tools: __office in the console ---------- */
  const gpu = process.env.NODE_ENV !== "production" ? createGpuProfiler(renderer.getContext() as WebGL2RenderingContext) : null;
  if (gpu) {
    Object.assign(window, {
      __office: {
        gpu: gpu.ms, renderer, uniforms: U, ao: post.aoUniforms, scene, hdr, lights: { ceilingLight, windowLight }, explore,
        get res() { return res; },
        /** pin the render scale (0.6-1), or undefined to let it follow the frame rate again */
        fixRes(v?: number) { pinned = v !== undefined; if (v) { res = v; sizeTargets(); } },
        /** look from (x, y, z) at (lx, ly, lz); view() goes back to the normal shot */
        view(x?: number, y?: number, z?: number, lx = 0, ly = 0.9, lz = -0.4) {
          if (explore) { if (x !== undefined) explore.flyTo(V(x, y!, z!), V(lx, ly, lz)); return; }   // fly camera: jump there
          debugView = x === undefined ? null : { pos: V(x, y!, z!), look: V(lx, ly, lz) };
        },
      },
    });
  }

  /* ---------- loop ---------- */
  const clock = new THREE.Clock();
  let lastT = 0, frameMs = 16, adjustAt = performance.now() / 1000 + 2.5, shadowsFor: unknown = null;

  renderer.setAnimationLoop(() => {
    if (sitting?.landed) return;                 // the CTF's page is the whole window; save the CPU/GPU for Python
    const t = clock.getElapsedTime(), now = performance.now() / 1000;
    const dt = Math.min(0.1, t - lastT);
    lastT = t;
    U.uTime.value = t;
    U.uFade.value = readyAt === null ? 1 : Math.max(0, 1 - (now - readyAt) / 1.2);

    const follow = 1 - Math.exp(-dt * 3);           // the camera follows the mouse softly
    mouse.sx += (mouse.x - mouse.sx) * follow;
    mouse.sy += (mouse.y - mouse.sy) * follow;

    screens.update(now, sitting ? sitting.bootAt : mode === "office" ? null : zoomAt);
    if (explore) {
      explore.update(dt);
      sitting?.update(dt, now);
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
      frameMs += (dt * 1000 - frameMs) * 0.05;
      if (now > adjustAt && !debugView && !pinned) {
        if (frameMs > 24 && res > 0.6) { res = Math.max(0.6, res - 0.1); sizeTargets(); adjustAt = now + 1.5; }
        else if (frameMs < 17.5 && res < 1) { res = Math.min(1, res + 0.05); sizeTargets(); adjustAt = now + 1.5; }
      }
      dev?.pose(t, screens.typing(now));
      // the room's shadows are drawn once (with him, once he's in), and again while your chair turns
      const casters = dev ? dev.model : scene;
      if (shadowsFor !== casters || sitting?.moving) { renderer.shadowMap.needsUpdate = true; shadowsFor = casters; }
      gpu?.mark("scene");
      renderer.setRenderTarget(hdr);
      renderer.render(scene, camera);
    }
    post.render(renderer, live, gpu?.mark);
    gpu?.mark(null);
  });

  return {
    signIn(name) {
      if (mode !== "office") return;
      screens.signIn(name);
      zoomAt = performance.now() / 1000;
      setMode("zoom");
    },
    signOut() {
      if (mode === "office") return;
      screens.signOut();
      U.uMix.value = 0;
      setMode("office");
    },
    sit() { sitting?.sit(performance.now() / 1000); },
    stand() { sitting?.stand(performance.now() / 1000); },
    dispose() {
      renderer.setAnimationLoop(null);
      ro.disconnect();
      if (sitting) removeEventListener("keydown", onInteractKey);
      removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      if (gpu) delete (window as { __office?: unknown }).__office;
      explore?.dispose();
      dev?.dispose();
      disposeGeometries(scene);
      for (const mat of [...Object.values(M), ...kits.materials, screenMat]) mat.dispose();
      for (const tex of [...textures, ...kits.textures, aoTex, lightTex, ceilLight]) tex.dispose();
      surfaces.dispose();
      screens.dispose();
      post.dispose();
      hdr.dispose();
      depth.dispose();
      env.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
