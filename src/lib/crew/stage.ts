import * as THREE from "three";
import { connection } from "@/lib/preload";
import { whenIdle } from "@/lib/slice";
import { prepareModel } from "@/lib/three/prepare";
import { FULLSCREEN_VERTEX, fullscreen } from "@/lib/three/renderer";
import { disposeAvatar, inPlace, loadClips, loadGltf, tidyAvatar } from "./avatar";
import { previewUrl, ROSTER } from "./roster";

/*
 * The crew picker's preview: the avatar rendered small, then turned into terminal green with an
 * ordered dither and a lit silhouette edge. Drag to turn it; Tab makes them wave.
 * Ported from dev/character-select/03-terminal.html.
 */

const PIX = 2;            // one terminal "pixel" = 2 screen pixels in the 3D pane
const LOAD_DELAY = 170;   // ms, debounce while the arrow key is held
const HELD = 120;         // ms: moves closer together than this are a held key

interface Entry {
  id: string;
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  idle: THREE.AnimationAction | null;
  wave: THREE.AnimationAction | null;
}

export function createStage(feed: HTMLElement, { onOsd }: { onOsd: (text: string) => void }) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: "low-power" });
  renderer.setPixelRatio(1);
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";   // see three/renderer.ts
  renderer.setClearColor(0x000000, 0);
  feed.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(27, 1, 0.1, 30);
  camera.position.set(0, 0.98, 4.5);
  camera.lookAt(0, 0.88, 0);

  // strong key from front-left, hard rims from behind, low fill
  const key = new THREE.DirectionalLight(0xffffff, 3.4); key.position.set(2.2, 3.2, 4);
  const rimR = new THREE.DirectionalLight(0xffffff, 4.2); rimR.position.set(3, 2, -3.5);
  const rimL = new THREE.DirectionalLight(0xffffff, 3.2); rimL.position.set(-3.5, 1.5, -2.5);
  const fill = new THREE.HemisphereLight(0xffffff, 0x223322, 0.55);
  scene.add(key, rimR, rimL, fill);

  const pivot = new THREE.Group(); scene.add(pivot);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.66, 64), new THREE.MeshBasicMaterial({ color: 0x777777, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.002; scene.add(ring);
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(0.95, 0.965, 64), new THREE.MeshBasicMaterial({ color: 0x333333, side: THREE.DoubleSide }));
  ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.002; scene.add(ring2);

  // ---- post pass: luminance -> terminal green, ordered dither, silhouette edge ----
  const hex = (h: number) => new THREE.Vector3((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255);
  const rt = new THREE.WebGLRenderTarget(8, 8, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
  const post = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: {
      tMap: { value: rt.texture }, uRes: { value: new THREE.Vector2(8, 8) },
      uBg: { value: hex(0x061008) },
      uPal: { value: [hex(0x0e3019), hex(0x1d6a34), hex(0x3cc05e), hex(0x6dff8e), hex(0xd4ffdd)] },
      uGain: { value: 1.35 },
    },
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform sampler2D tMap; uniform vec2 uRes; uniform vec3 uBg; uniform vec3 uPal[5]; uniform float uGain;
      varying vec2 vUv;
      const float B[16] = float[16](0.,8.,2.,10., 12.,4.,14.,6., 3.,11.,1.,9., 15.,7.,13.,5.);
      void main(){
        vec2 px = 1.0 / uRes;
        vec4 s = texture2D(tMap, vUv);
        float a = s.a;
        float an = min(min(texture2D(tMap, vUv + vec2(px.x, 0.)).a, texture2D(tMap, vUv - vec2(px.x, 0.)).a),
                       min(texture2D(tMap, vUv + vec2(0., px.y)).a, texture2D(tMap, vUv - vec2(0., px.y)).a));
        if (a < 0.5) { gl_FragColor = vec4(uBg, 1.0); return; }
        float lum = dot(s.rgb, vec3(0.2126, 0.7152, 0.0722));
        lum = pow(clamp(lum * uGain, 0.0, 1.0), 0.5);
        ivec2 p = ivec2(mod(floor(vUv * uRes), 4.0));
        float t = B[p.y * 4 + p.x] / 16.0 - 0.47;
        float v = clamp(lum * 4.0 + t * 0.9, 0.0, 4.0);
        int idx = int(floor(v + 0.5));
        if (an < 0.5) idx = max(idx, 2);
        vec3 c = uPal[0];
        for (int i = 1; i < 5; i++) if (i <= idx) c = uPal[i];
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const quad = fullscreen(post);

  function resize() {
    const w = Math.max(16, feed.clientWidth), h = Math.max(16, feed.clientHeight);
    renderer.setSize(w, h, false);
    const rw = Math.ceil(w / PIX), rh = Math.ceil(h / PIX);
    rt.setSize(rw, rh);
    post.uniforms.uRes.value.set(rw, rh);
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 27 * (0.8 / (w / h)) : 27;   // keep the whole body in narrow panes
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(feed);
  resize();

  // ---- model cache ----
  const cache = new Map<string, Entry>();
  const inflight = new Map<string, Promise<Entry>>();
  let wanted: string | null = null, current: Entry | null = null, loadTimer = 0, movedAt = -Infinity, disposed = false;
  let loadingAll = false;

  function disposeEntry(en: Entry) {
    en.mixer.stopAllAction(); en.mixer.uncacheRoot(en.root);
    disposeAvatar(en.root);
  }

  function loadModel(id: string): Promise<Entry> {
    const p = ROSTER.find(r => r.id === id)!;
    const have = cache.get(id);
    if (have) return Promise.resolve(have);
    const going = inflight.get(id);
    if (going) return going;
    // the pack downloads alongside the model; without it they just stand still
    const pack = loadClips(p.female).catch(err => { console.warn("clips failed", err); return [] as THREE.AnimationClip[]; });
    const pr = loadGltf(previewUrl(id), x => {
      if (id === wanted && x.total) onOsd(`reading ${p.handle} ${Math.round(100 * x.loaded / x.total)}%`);
    }).then(async g => {
      const root = g.scene;
      tidyAvatar(root);
      const en: Entry = { id, root, mixer: new THREE.AnimationMixer(root), idle: null, wave: null };
      const clips = await pack;
      const by = (n: string) => clips.find(c => c.name === n);
      const idle = by("idle"), wave = by("wave");
      if (idle) en.idle = en.mixer.clipAction(inPlace(idle).clip);
      if (wave) { en.wave = en.mixer.clipAction(inPlace(wave).clip); en.wave.setLoop(THREE.LoopOnce, 1); en.wave.clampWhenFinished = true; }
      // their shaders compile without blocking before they show (three/prepare.ts): no hitch on arrival
      if (!disposed) await prepareModel(renderer, root, camera, rt, scene);
      if (disposed) { disposeEntry(en); throw new Error("disposed"); }
      cache.set(id, en);
      return en;
    }).finally(() => inflight.delete(id));
    inflight.set(id, pr);
    return pr;
  }

  /**
   * Everyone, one at a time, nearest to the selection first (the rest only while the page is idle): then moving to anybody
   * swaps at once. All 40 previews are ~44 MB on the GPU, and go when the page does.
   */
  async function loadEveryone() {
    if (loadingAll || connection()?.saveData) return;
    loadingAll = true;
    while (!disposed && wanted && cache.has(wanted)) {       // whoever is wanted goes first; attach() starts this again
      const at = ROSTER.findIndex(r => r.id === wanted);
      const next = ROSTER.map((r, i) => ({ id: r.id, far: Math.abs(i - at) })).filter(r => !cache.has(r.id)).sort((a, b) => a.far - b.far)[0];
      if (!next) break;
      if (next.far > 3) await new Promise<void>(resolve => { whenIdle(resolve, 300); });
      if (disposed) break;
      try { await loadModel(next.id); } catch { break; }     // the Wi-Fi: goes on at the next move
    }
    loadingAll = false;
  }

  // ---- animation state ----
  let angle = 0, spin = false, holdUntil = 0, waveTimer = 0;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  function playWave() {
    const en = current; if (!en || en.id !== wanted) return;   // not the one on their way out
    spin = false; clearTimeout(waveTimer);
    if (en.wave) {
      en.wave.reset().play();
      if (en.idle) en.idle.crossFadeTo(en.wave, 0.25, false);
      const dur = en.wave.getClip().duration;
      waveTimer = window.setTimeout(() => {
        if (current !== en) return;
        if (en.idle && en.wave) { en.idle.reset().play(); en.wave.crossFadeTo(en.idle, 0.4, false); }
        spin = true;
      }, dur * 1000);
    } else spin = true;
  }

  /** `en` takes the place of whoever is there, in the same frame */
  function attach(en: Entry) {
    detach();
    current = en;
    pivot.add(en.root);
    angle = 0; pivot.rotation.y = 0;
    if (en.idle) en.idle.reset().play();
    onOsd("");
    waveTimer = window.setTimeout(playWave, 150);
    void loadEveryone();
  }

  function detach() {
    clearTimeout(waveTimer);
    if (current) { pivot.remove(current.root); current.mixer.stopAllAction(); current = null; }
  }

  /** Whoever is there stays until `id` is ready: no gap. */
  function show(id: string | null) {
    if (id === wanted) return;
    wanted = id; clearTimeout(loadTimer);
    if (!id) { detach(); onOsd(""); return; }
    if (current?.id === id) { onOsd(""); void loadEveryone(); return; }   // back before the other one came
    const now = performance.now(), held = now - movedAt < HELD;
    movedAt = now;
    const have = cache.get(id);
    if (have) { attach(have); return; }
    onOsd(`reading ${ROSTER.find(r => r.id === id)?.handle} ...`);
    loadTimer = window.setTimeout(() => {
      loadModel(id).then(en => { if (wanted === id && current !== en) attach(en); })
        .catch(err => {
          if (disposed) return;
          console.warn(err);
          if (wanted !== id) return;
          detach();                                    // not somebody else under their name
          onOsd(`read error: ${ROSTER.find(r => r.id === id)?.handle}`);
        });
    }, held ? LOAD_DELAY : 0);
  }

  // ---- drag to turn ----
  let drag: number | null = null;
  const onDown = (e: PointerEvent) => { drag = e.clientX; feed.setPointerCapture(e.pointerId); };
  const onMove = (e: PointerEvent) => { if (drag === null) return; angle += (e.clientX - drag) * 0.012; drag = e.clientX; holdUntil = performance.now() + 2500; };
  const endDrag = () => { drag = null; };
  feed.addEventListener("pointerdown", onDown);
  feed.addEventListener("pointermove", onMove);
  feed.addEventListener("pointerup", endDrag);
  feed.addEventListener("pointercancel", endDrag);

  // ---- loop ----
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    if (current) {
      current.mixer.update(dt);
      const now = performance.now();
      if (drag !== null || now < holdUntil) { /* the user is turning it */ }
      else if (spin && !reduce) angle += dt * 0.45;
      else if (!spin) { const t = Math.round(angle / (2 * Math.PI)) * 2 * Math.PI; angle += (t - angle) * (1 - Math.exp(-5 * dt)); }
      pivot.rotation.y = angle;
    }
    pivot.visible = !!current;
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, camera);
    renderer.setRenderTarget(null); renderer.render(quad.scene, quad.camera);
  });

  return {
    show,
    wave: playWave,
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      clearTimeout(waveTimer); clearTimeout(loadTimer);
      ro.disconnect();
      feed.removeEventListener("pointerdown", onDown);
      feed.removeEventListener("pointermove", onMove);
      feed.removeEventListener("pointerup", endDrag);
      feed.removeEventListener("pointercancel", endDrag);
      detach();
      for (const en of cache.values()) disposeEntry(en);
      cache.clear();
      for (const m of [ring, ring2]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
      quad.dispose(); post.dispose();
      rt.dispose();
      renderer.dispose();
      renderer.forceContextLoss();                  // the office needs the memory now, not whenever this is collected
      renderer.domElement.remove();
    },
  };
}

export type Stage = ReturnType<typeof createStage>;
