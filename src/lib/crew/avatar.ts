import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { clipsUrl } from "./roster";

/* Loading a crew member's avatar and motion: shared by the crew picker and the office. */

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);   // the Rocketbox files are meshopt-compressed
export const loadGltf = (url: string, onProgress?: (e: ProgressEvent) => void) =>
  new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((res, rej) => loader.load(url, res, onProgress, rej));

const packs = new Map<boolean, Promise<THREE.AnimationClip[]>>();
/** The animation pack for a body (idle, walk, wave, sit_down_chair, stand_up_chair, ...), loaded once per page. */
export function loadClips(female: boolean) {
  let p = packs.get(female);
  if (!p) {
    p = loadGltf(clipsUrl(female)).then(g => g.animations);
    p.catch(() => packs.delete(female));           // let a later call try again
    packs.set(female, p);
  }
  return p;
}

/** Rocketbox materials made to behave: no chrome skin, hair and lashes cut out instead of blended. */
export function tidyAvatar(root: THREE.Object3D) {
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    for (const m of [mesh.material].flat() as THREE.MeshStandardMaterial[]) {
      if (m.metalness > 0.1) m.metalness = 0.1;
      if (m.transparent || /hair|lash|brow/i.test(m.name || "")) { m.alphaTest = 0.02; mesh.renderOrder = 2; }
    }
  });
}

/** Everything an avatar owns on the GPU. */
export function disposeAvatar(root: THREE.Object3D) {
  root.traverse(o => {
    const mesh = o as THREE.SkinnedMesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.skeleton) mesh.skeleton.dispose();
    if (mesh.material) for (const m of [mesh.material].flat()) {
      for (const v of Object.values(m)) if ((v as THREE.Texture | null)?.isTexture) (v as THREE.Texture).dispose();
      m.dispose();
    }
  });
}

const HIPS = "Bip01_Pelvis.position";               // GLTFLoader turns the spaces in bone names into underscores

/**
 * The clip played in place: its hips keep their first-frame x/z (x keeps its sway if `keepX`), and how
 * far they travel becomes `drift(t)`, model space (+z is forward), for the caller to move him by.
 * The pack's walk carries him 1.2 m per cycle and the chair clips 0.4-0.5 m back or forward; played
 * as they are, they would fight the code that moves him.
 */
export function inPlace(clip: THREE.AnimationClip, { keepX = false } = {}) {
  const c = clip.clone();
  const track = c.tracks.find(t => t.name === HIPS);
  if (!track) return { clip: c, drift: (_t: number, out: THREE.Vector3) => out.set(0, 0, 0) };
  const at = track.clone().createInterpolant();
  const v = track.values, x0 = v[0], z0 = v[2];
  for (let i = 0; i < v.length; i += 3) {
    if (!keepX) v[i] = x0;
    v[i + 2] = z0;
  }
  return {
    clip: c,
    drift(t: number, out: THREE.Vector3) {
      const r = at.evaluate(t);
      return out.set(keepX ? 0 : r[0] - x0, 0, r[2] - z0);
    },
  };
}
