import * as THREE from "three";
import { box, Builder, cyl, lathe, rbox } from "./builder";
import { rng } from "./paint";

/* The furniture kit shared by every Artificialslop interior: plain materials and props. */

export const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
/** Unlit and brighter than white, so it blooms: screens, light panels, signs. */
export const glow = (v: number, map: THREE.Texture | null = null) => new THREE.MeshBasicMaterial({ map, color: new THREE.Color(v, v, v) });

export function createKit() {
  return {
    trim:   std({ color: 0xb8bbbf, roughness: 0.35, metalness: 0.8 }),
    chrome: std({ color: 0x2a2a2a, roughness: 0.3, metalness: 0.85 }),
    desk:   std({ color: 0xd2d0c9, roughness: 0.45 }),
    chair:  std({ color: 0x2b2d33, roughness: 0.85 }),
    glass:  std({ color: 0x0c0e0d, roughness: 0.12, metalness: 0.1 }),
    paper:  std({ color: 0xf2f0ea, roughness: 0.9 }),
    pot:    std({ color: 0x9c5430, roughness: 0.8 }),
    planter:std({ color: 0x31363d, roughness: 0.6 }),
    soil:   std({ color: 0x2c2017, roughness: 1 }),
    dead:   std({ color: 0x6b5634, roughness: 0.9, side: THREE.DoubleSide }),
    leaf:   std({ color: 0x3f7a3a, roughness: 0.7, side: THREE.DoubleSide }),
    light:  glow(4.2),
  };
}

export type Kit = ReturnType<typeof createKit>;

/** Office chair. Local frame: seat at the origin, back towards +z. */
export function chair(b: Builder, K: Kit, x: number, z: number, ry: number) {
  b.at(x, 0, z, ry, () => {
    b.put(rbox(0.48, 0.08, 0.46, 0.03), K.chair, 0, 0.45, 0);
    b.put(rbox(0.46, 0.56, 0.07, 0.03), K.chair, 0, 0.88, 0.25, 0, 0.12);
    b.put(box(0.05, 0.34, 0.04), K.chrome, 0, 0.6, 0.23);
    b.put(cyl(0.025, 0.025, 0.34, 10), K.chrome, 0, 0.24, 0);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      b.put(box(0.04, 0.03, 0.3), K.chrome, Math.sin(a) * 0.15, 0.06, Math.cos(a) * 0.15, a);
      b.put(new THREE.SphereGeometry(0.025, 8, 6), K.chrome, Math.sin(a) * 0.3, 0.025, Math.cos(a) * 0.3);
    }
    for (const s of [-1, 1]) {
      b.put(box(0.035, 0.2, 0.035), K.chrome, s * 0.26, 0.58, 0.06);
      b.put(rbox(0.06, 0.03, 0.24, 0.01), K.chair, s * 0.26, 0.69, 0.03);
    }
    b.circle(0, 0, 0.3, 0.3, 0.14);
  });
}

/**
 * A potted plant. The desk version is small and dead (nobody waters it);
 * the lobby version is a tall planter that the cleaning company looks after.
 */
export function plant(b: Builder, K: Kit, x: number, y: number, z: number, { dead = false, seed = 5 } = {}) {
  const s = dead ? 1 : 2.6;
  const r = rng(seed);
  b.at(x, y, z, 0, () => {
    if (dead) b.put(lathe([[0, 0], [0.055, 0], [0.07, 0.13], [0.075, 0.14], [0.075, 0.15], [0, 0.15]], 24), K.pot);
    else {
      b.put(lathe([[0, 0], [0.16, 0], [0.19, 0.42], [0.2, 0.44], [0, 0.44]], 24), K.planter);
      b.circle(0, 0, 0.2, 0.45, 0.12);
    }
    const top = dead ? 0.135 : 0.43;
    b.put(new THREE.CircleGeometry(dead ? 0.068 : 0.18, 20), K.soil, 0, top, 0, 0, -Math.PI / 2);
    const leaves = dead ? 7 : 14;
    for (let i = 0; i < leaves; i++) {
      const a = (i / leaves) * Math.PI * 2 + r();
      const lift = dead ? 0.21 : 0.42 + r() * 0.45;
      const bend = dead ? -1.1 - r() * 0.4 : -0.35 - r() * 0.5;
      b.put(cyl(0.003 * s, 0.004 * s, 0.16 * s, 5), dead ? K.dead : K.leaf, Math.cos(a) * 0.02 * s, top + 0.08 * s, Math.sin(a) * 0.02 * s, -a, 0, 0.25);
      b.put(new THREE.PlaneGeometry(0.035 * s, 0.12 * s * (dead ? 1 : 1.6)), dead ? K.dead : K.leaf,
        Math.cos(a) * 0.08 * s, dead ? 0.22 : lift, Math.sin(a) * 0.08 * s, Math.PI / 2 - a, bend, 0);
    }
  });
}

/** A grid of ceiling light panels at height `h`. Their light pools go into the floor bake. */
export function ceilingLights(b: Builder, K: Kit, xs: number[], zs: number[], h: number) {
  for (const x of xs) for (const z of zs) {
    b.put(box(0.66, 0.03, 1.26), K.trim, x, h - 0.012, z);
    b.put(new THREE.PlaneGeometry(0.6, 1.2), K.light, x, h - 0.03, z, 0, Math.PI / 2);
    b.layout.lights.push({ x, z });
  }
}
