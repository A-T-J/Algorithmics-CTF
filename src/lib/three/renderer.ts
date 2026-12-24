import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { precompile } from "./prepare";

/**
 * The renderer every 3D view uses. Antialiasing comes from the render target (MSAA), and
 * shadow maps are only redrawn when asked (`shadowMap.needsUpdate`), because the rooms barely move.
 */
export function createRenderer(host: HTMLElement, shadowType: THREE.ShadowMapType = THREE.PCFSoftShadowMap) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = shadowType;
  renderer.shadowMap.autoUpdate = false;
  // asking whether a shader failed makes the page wait for the GPU each time; only worth knowing while developing
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
  Object.assign(renderer.domElement.style, { display: "block", width: "100%", height: "100%" });
  host.appendChild(renderer.domElement);
  return renderer;
}

/**
 * Colours brighter than white in 32 bits a pixel instead of 64, for what a view draws its scene into:
 * the same picture for less memory traffic, which is what an integrated GPU runs short of. No alpha.
 */
export const HDR = { type: THREE.HalfFloatType, format: THREE.RGBFormat, internalFormat: "R11F_G11F_B10F" } as const;

/** three's own parts of the generator (r170), needed to compile its shaders ahead of time */
type Pmrem = THREE.PMREMGenerator & {
  _setSize(size: number): void; _allocateTargets(): THREE.WebGLRenderTarget;
  _blurMaterial: THREE.ShaderMaterial; _lodPlanes: THREE.BufferGeometry[];
};

/**
 * Reflections and soft light from `room`, as seen from its origin. three compiles the shaders this takes
 * one by one while the page waits (0.3-0.4 s on a UHD 620); here they compile first, without blocking.
 */
export async function environmentFrom(renderer: THREE.WebGLRenderer, room: THREE.Scene, sigma: number, near = 0.1, far = 100) {
  const pmrem = new THREE.PMREMGenerator(renderer) as Pmrem;
  pmrem._setSize(256);                               // what fromScene uses
  const target = pmrem._allocateTargets();           // makes the blur's shader; only its type matters here
  const backdrop = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false }));
  const camera = new THREE.PerspectiveCamera(90, 1, near, far);
  await Promise.all([
    precompile(renderer, room, camera, target),
    precompile(renderer, backdrop, camera, target),
    precompile(renderer, new THREE.Mesh(pmrem._lodPlanes[0], pmrem._blurMaterial), camera, target),
  ]);
  const env = pmrem.fromScene(room, sigma, near, far);
  target.dispose();
  backdrop.geometry.dispose();
  backdrop.material.dispose();
  pmrem.dispose();
  return env;
}

/** Soft studio reflections for metal and glossy floors. */
export async function createEnvironment(renderer: THREE.WebGLRenderer) {
  const room = new RoomEnvironment();
  const env = await environmentFrom(renderer, room, 0.04);
  room.dispose();
  return env;
}

/** A full-screen pass: one triangle pair, drawn with `material`. */
export function fullscreen(material: THREE.ShaderMaterial) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  return { scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), dispose: () => quad.geometry.dispose() };
}

export function disposeGeometries(root: THREE.Object3D) {
  root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
}

export const FULLSCREEN_VERTEX = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
