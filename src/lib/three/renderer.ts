import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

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
  Object.assign(renderer.domElement.style, { display: "block", width: "100%", height: "100%" });
  host.appendChild(renderer.domElement);
  return renderer;
}

/** Soft studio reflections for metal and glossy floors. */
export function createEnvironment(renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
  pmrem.dispose();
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
