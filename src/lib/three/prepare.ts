import * as THREE from "three";
import { fragment as VSM_FRAGMENT, vertex as VSM_VERTEX } from "three/src/renderers/shaders/ShaderLib/vsm.glsl.js";
import { CANCELLED, drain } from "@/lib/slice";

/*
 * Getting a scene onto the GPU before its first frame, so that frame doesn't stall.
 *
 * Shader programs are the big cost: on an Intel UHD 620 each one takes 40-200 ms to link, and three.js
 * links them in the middle of the first render, one after another, blocking the page. With
 * KHR_parallel_shader_compile, they can all be handed to the GPU process at once and waited for
 * without blocking. Chrome then also keeps the compiled programs on disk, so the next visit is faster.
 *
 * A program depends on where it draws: three bakes the output colour space and tone mapping into it,
 * and those differ between the canvas and a render target. So each compile names its target, and a
 * program compiled for the wrong one would simply be compiled again at the first frame.
 */

/**
 * Compile everything `scene` draws, as drawn into `target` and lit by `lights` (default: the scene
 * itself). renderer.compile queues every program at once without waiting; this then waits for all of
 * them (see allProgramsReady), without blocking the page.
 */
export function precompile(renderer: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera,
                           target: THREE.WebGLRenderTarget | null, lights: THREE.Scene | null = null): Promise<void> {
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.compile(scene, camera, lights);
  renderer.setRenderTarget(prev);
  return allProgramsReady(renderer);
}

/** The same for a whole room: its programs are queued in slices (each takes a few ms to write), then waited for. */
export async function precompileScene(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera,
                                      target: THREE.WebGLRenderTarget | null, budget: number | (() => number), cancelled: () => boolean): Promise<void> {
  function* queue() {
    const meshes: THREE.Object3D[] = [];
    scene.traverse(o => { if ((o as THREE.Mesh).isMesh) meshes.push(o); });
    for (const mesh of meshes) {
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.compile(mesh, camera, scene);         // lit by the scene; a program two meshes share is made once
      renderer.setRenderTarget(prev);
      yield;
    }
  }
  await drain(queue(), budget, cancelled);
  return allProgramsReady(renderer);
}

type Program = { isReady(): boolean };
/** gives up waiting after this: a program that never finishes compiles in the first frame instead */
const COMPILE_WAIT_MS = 20_000;

/**
 * Wait for every program the renderer has. (three's compileAsync only waits for each material's latest
 * program, but a material can have more: a transparent double-sided one is drawn twice, back faces then
 * front, with a program each, and a material shared by different kinds of mesh gets one per kind; the
 * first frame would stall on those, up to a second each on a cold UHD 620.) Stops if the context is
 * lost (the view was disposed meanwhile), so the wait always ends.
 */
function allProgramsReady(renderer: THREE.WebGLRenderer): Promise<void> {
  const programs = renderer.info.programs as unknown as Program[] | null;
  const gl = renderer.getContext(), until = performance.now() + COMPILE_WAIT_MS;
  return new Promise(resolve => {
    const check = () => {
      if (gl.isContextLost() || performance.now() > until || (programs ?? []).every(p => p.isReady())) resolve();
      else setTimeout(check, 10);
    };
    check();
  });
}

/**
 * three's build strips comments and blank lines from its GLSL; a shader imported from three/src has
 * them. A program is keyed by its exact source, so make ours the same text as three's.
 */
const glsl = (s: string) => s.trim().replace(/\r/g, "").replace(/[ \t]*\/\/.*\n/g, "").replace(/[ \t]*\/\*[\s\S]*?\*\//g, "").replace(/\n{2,}/g, "\n");

const FLIP = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };

/**
 * Compile the shadow pass's depth programs for the shadow casters in `casters` (default: the whole
 * scene), lit as in `scene`. three's shadow map makes them on the fly from each caster's material
 * (side, map, alpha test: WebGLShadowMap.getDepthMaterial); the same settings on our own depth
 * materials give the same programs. Instanced casters are left to the first frame.
 *
 * Resolves to `release`. Our depth materials hold the programs until it is called (on dispose):
 * disposed earlier, three would delete the programs and compile them again in the first frame.
 */
export function precompileShadows(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera,
                                  casters: THREE.Object3D = scene): Promise<() => void> {
  const proxies = new THREE.Scene(), seen = new Set<string>(), made: THREE.Material[] = [];
  const vsm = renderer.shadowMap.type === THREE.VSMShadowMap;
  casters.traverseVisible(o => {
    const mesh = o as THREE.Mesh, skinned = mesh as THREE.SkinnedMesh;
    // (a variance shadow map also draws what only receives shadows: WebGLShadowMap.js, renderObject)
    if (!mesh.isMesh || !(mesh.castShadow || (vsm && mesh.receiveShadow)) || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
    for (const m of [mesh.material].flat()) {
      const side = m.shadowSide ?? (vsm ? m.side : FLIP[m.side]);
      const map = (m as THREE.MeshStandardMaterial).map ?? null, alphaMap = (m as THREE.MeshStandardMaterial).alphaMap ?? null;
      const key = `${side}|${!!map}|${!!alphaMap}|${m.alphaTest > 0}|${!!mesh.geometry.morphAttributes.position}|${!!skinned.isSkinnedMesh}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side, map, alphaMap, alphaTest: m.alphaTest });
      made.push(depth);
      let proxy: THREE.Mesh;
      if (skinned.isSkinnedMesh) {
        const s = new THREE.SkinnedMesh(mesh.geometry, depth);
        s.bind(skinned.skeleton, skinned.bindMatrix);
        proxy = s;
      } else proxy = new THREE.Mesh(mesh.geometry, depth);
      proxy.receiveShadow = mesh.receiveShadow;
      proxies.add(proxy);
    }
  });
  // Variance shadow maps are blurred by two passes whose materials three keeps to itself; the same
  // shaders with the same defines (WebGLShadowMap.js, VSMPass) give the same two programs.
  if (vsm && casters === scene) {
    const samples = new Set<number>();
    scene.traverseVisible(o => { const l = o as THREE.DirectionalLight; if (l.isLight && l.castShadow && l.shadow) samples.add(l.shadow.blurSamples); });
    const plane = new THREE.PlaneGeometry(2, 2);
    for (const n of samples) {
      const vertical = new THREE.ShaderMaterial({
        defines: { VSM_SAMPLES: n },
        uniforms: { shadow_pass: { value: null }, resolution: { value: new THREE.Vector2() }, radius: { value: 4 } },
        vertexShader: glsl(VSM_VERTEX), fragmentShader: glsl(VSM_FRAGMENT),
      });
      const horizontal = vertical.clone();
      horizontal.defines.HORIZONTAL_PASS = 1;
      for (const m of [vertical, horizontal]) {
        made.push(m);
        proxies.add(new THREE.Mesh(plane, m));
        seen.add(`vsm|${n}|${m === horizontal}`);
      }
    }
  }
  if (!seen.size) return Promise.resolve(() => {});
  // Any render target will do: the shadow pass draws into one (linear output, no tone mapping). It
  // draws with the scene's lights but no scene (no environment, no fog), so hide those meanwhile:
  // precompile makes its programs before it returns.
  const target = new THREE.WebGLRenderTarget(1, 1);
  const { environment, fog } = scene;
  scene.environment = null;
  scene.fog = null;
  const done = precompile(renderer, proxies, camera, target, scene);
  scene.environment = environment;
  scene.fog = fog;
  target.dispose();                                // only its type mattered
  const release = () => { for (const m of made) m.dispose(); };
  return done.then(() => release, () => release);
}

/** A model (an avatar, the robot) ready to draw: its shaders compiled and its textures uploaded, without stalling a frame. */
export async function prepareModel(renderer: THREE.WebGLRenderer, model: THREE.Object3D, camera: THREE.Camera,
                                   target: THREE.WebGLRenderTarget | null, lights: THREE.Scene) {
  await precompile(renderer, model, camera, target, lights);
  await drain(touchPrograms(renderer), 4);
  await drain(uploadTextures(renderer, texturesOf(model)), 4);
}

type LinkedProgram = Program & { getUniforms(): unknown; getAttributes(): unknown };
const touched = new WeakSet<object>();

/**
 * The first use of a compiled program still costs 10-30 ms on ANGLE/D3D11 (the GPU process finishes
 * linking it then), so a first frame that uses thirty of them stalls for half a second even after
 * compileAsync. This does each program's first use (three looks up its uniforms and attributes), one
 * per step: a generator for drain(), run before the first frame.
 */
export function* touchPrograms(renderer: THREE.WebGLRenderer) {
  for (const p of (renderer.info.programs ?? []) as unknown as LinkedProgram[]) {
    if (touched.has(p) || !p.isReady()) continue;
    touched.add(p);
    p.getUniforms();
    p.getAttributes();
    yield;
  }
}

/**
 * Resolves once the GPU has finished everything asked of it so far, without blocking the page. The GPU
 * process does one thing at a time: ask it for something that needs an answer (a new WebGL context)
 * behind a queue of work, and the page freezes until the queue is done, 1.4 s on a UHD 620.
 */
export function gpuDone(renderer: THREE.WebGLRenderer): Promise<void> {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), until = performance.now() + 5000;
  gl.flush();
  return new Promise(resolve => {
    const check = () => {
      const waiting = fence && !gl.isContextLost() && performance.now() < until && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED;
      if (waiting) { setTimeout(check, 4); return; }
      if (fence) gl.deleteSync(fence);
      resolve();
    };
    setTimeout(check, 0);
  });
}

/** a layer nothing else uses, to draw a few meshes at a time */
const WARM = 30;

/**
 * Draw the scene into `target` a few meshes at a time, waiting for the GPU in between. The driver does
 * the last of its work at each mesh's first draw (its buffers, its final shader code); all in one frame,
 * that stalls the whole browser. Meshes out of the camera's sight are drawn too, so turning round is smooth.
 * `only`: just this part of the scene (someone who came in later).
 */
export async function warmDraws(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera,
                                target: THREE.WebGLRenderTarget, cancelled: () => boolean, batch = 4, only: THREE.Object3D = scene) {
  const meshes: THREE.Object3D[] = [], mask = camera.layers.mask;
  only.traverseVisible(o => { if ((o as THREE.Mesh).isMesh) meshes.push(o); });
  scene.traverseVisible(o => { if ((o as THREE.Light).isLight) o.layers.enable(WARM); });     // the same lights, or the programs would differ
  for (let i = 0; i < meshes.length; i += batch) {
    const some = meshes.slice(i, i + batch), culled = some.map(m => m.frustumCulled);
    for (const m of some) { m.layers.enable(WARM); m.frustumCulled = false; }
    camera.layers.set(WARM);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(prev);
    camera.layers.mask = mask;
    some.forEach((m, k) => { m.layers.disable(WARM); m.frustumCulled = culled[k]; });
    await gpuDone(renderer);
    if (cancelled()) throw CANCELLED;
  }
}

/** Every texture the scene's materials use. */
export function texturesOf(root: THREE.Object3D) {
  const out = new Set<THREE.Texture>();
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of [mesh.material].flat()) for (const v of Object.values(m)) if ((v as THREE.Texture | null)?.isTexture) out.add(v as THREE.Texture);
  });
  return out;
}

/**
 * Upload textures now, one per step (a generator for drain()), instead of all inside the first frame.
 * Textures whose image hasn't arrived are left for later.
 */
export function* uploadTextures(renderer: THREE.WebGLRenderer, textures: Iterable<THREE.Texture>) {
  for (const t of textures) {
    const img = t.image as { width?: number; complete?: boolean } | undefined;
    if (!img || (img as HTMLImageElement).complete === false) continue;
    if ((t as THREE.DataTexture).isDataTexture && t.version > 0 && t.source.dataReady && (img.width ?? 0) >= 1024) yield* uploadInStrips(renderer, t as THREE.DataTexture);
    else renderer.initTexture(t);
    yield;
  }
}

const STRIP = 256;                                 // rows at a time

/** A big picture in memory (the city, 16 MB) a strip at a time: in one go it holds the page up for 170 ms. */
function* uploadInStrips(renderer: THREE.WebGLRenderer, t: THREE.DataTexture) {
  const { data, width, height } = t.image, mips = t.generateMipmaps;
  t.source.dataReady = false;                      // make room for it, but send nothing yet
  renderer.initTexture(t);
  t.source.dataReady = true;
  const from = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, width, height, t.format as THREE.PixelFormat, t.type), at = new THREE.Vector2();
  from.colorSpace = t.colorSpace;
  for (let y = 0; y < height; y += STRIP) {
    yield;
    const end = Math.min(height, y + STRIP);
    t.generateMipmaps = mips && end === height;    // the smaller sizes are made once, from the whole
    renderer.copyTextureToTexture(from, t, new THREE.Box2(new THREE.Vector2(0, y), new THREE.Vector2(width, end)), at.set(0, y));
  }
  t.generateMipmaps = mips;
}
